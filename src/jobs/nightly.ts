// The nightly pull: Search Console, GA4, Google Business Profile, Google Ads and Meta for every active client with that account linked.
// Run: pnpm jobs:nightly [--only=gsc,ga4,gbp,google,meta,sheets,docs,publish] [--client=<slug>] [--days=35] [--months=13]
// The SEO sources also save each month's numbers for the monthly SEO report (seoMonth.ts): this month and last month each
// night, 13 months on a client's first pull, or --months=N (e.g. to fill in past months for a client already set up).
// While SHEETS_SYNC=on is in .env it also brings the SEO deliverables in from the Google Sheets (sheetsSync.ts),
// and, when DOCS_FROM=YYYY-MM is set too, the article text from each deliverable's Google Doc (docs.ts).
// A client's first pull goes back further (16 months of search numbers, 13 months of ads) so the charts start full.
// Errors are saved on the client (shown on its Connections page) and never stop the other clients.
// Last, scheduled SEO deliverables whose publish date has come are marked published (publishDue.ts).
import { and, eq } from 'drizzle-orm'
import { clients } from '../db/schema'
import { db, pg, dayIn, recentMonths, type Client } from './common'
import { googleReady, hasOAuth } from './google'
import { syncGsc } from './gsc'
import { syncGa4 } from './ga4'
import { syncGbp } from './gbp'
import { syncSeoMonths } from './seoMonth'
import { googleAdsReady, syncGoogleAds } from './googleAds'
import { metaReady, syncMeta } from './meta'
import { syncSheets } from './sheetsSync'
import { syncDocs } from './docs'
import { publishDue } from './publishDue'
import { flushReports, monitored, reportError, reportWarning } from './sentry'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]
const only = arg('only')?.split(',')
const want = (k: string) => !only || only.includes(k)
const daysArg = Number(arg('days')) || null
const monthsArg = Math.min(Number(arg('months')) || 0, 16) || null // Search Console keeps 16 months
const seoMonths = (first: boolean) => recentMonths(monthsArg ?? (first ? 13 : 2))

type Job = { key: string; label: string; linked: (c: Client) => unknown; ready: () => boolean; setup: string; run: (c: Client, first: boolean) => Promise<string> }
const SEO: Job[] = [
  { key: 'gsc', label: 'Search Console', linked: (c) => c.gscSite, ready: googleReady, setup: 'the Google sign-in',
    run: async (c, first) => `${await syncGsc(c, daysArg ?? (first ? 480 : 35))}, ${await syncSeoMonths(c, 'gsc', seoMonths(first))}` },
  { key: 'ga4', label: 'GA4', linked: (c) => c.ga4Property, ready: googleReady, setup: 'the Google sign-in',
    run: async (c, first) => `${await syncGa4(c, daysArg ?? (first ? 480 : 35), recentMonths(first ? 13 : 2))}, ${await syncSeoMonths(c, 'ga4', seoMonths(first))}` },
  { key: 'gbp', label: 'Business Profile', linked: (c) => c.gbpLocations.length, ready: hasOAuth, setup: 'the Google sign-in',
    run: async (c, first) => `${await syncGbp(c, daysArg)}, ${await syncSeoMonths(c, 'gbp', seoMonths(first))}` },
]
const ADS: Job[] = [
  { key: 'google', label: 'Google Ads', linked: (c) => c.googleAdsCustomer, ready: googleAdsReady, setup: 'the Google sign-in',
    run: (c, first) => syncGoogleAds(c, daysArg ?? (first ? 400 : 35), recentMonths(first ? 13 : 2)) },
  { key: 'meta', label: 'Meta', linked: (c) => c.metaAdAccount, ready: metaReady, setup: 'the Meta access token',
    run: (c, first) => syncMeta(c, daysArg ?? (first ? 400 : 35), recentMonths(first ? 13 : 2)) },
]

// runs one group of jobs for a client; returns the error text to save (null = all fine) and whether anything worked
async function runGroup(c: Client, jobs: Job[], first: boolean) {
  const errors: string[] = []
  let ok = false, ran = false
  for (const j of jobs) {
    if (!want(j.key) || !j.linked(c)) continue
    ran = true
    if (!j.ready()) {
      console.log(`  ${j.label}: skipped, ${j.setup} isn’t set up on the server yet`)
      errors.push(`${j.label}: ${j.setup} isn’t set up on the server yet.`)
      continue
    }
    try {
      console.log(`  ${j.label}: ${await j.run(c, first)}`)
      ok = true
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`  ${j.label} failed: ${msg}`)
      errors.push(`${j.label}: ${msg}`)
    }
  }
  return { ran, ok, error: errors.length ? errors.join(' ') : null }
}

async function main() {
  const slug = arg('client')
  const list = await db.select().from(clients).where(and(eq(clients.active, true), slug ? eq(clients.slug, slug) : undefined)).orderBy(clients.name)
  if (slug && !list.length) throw new Error(`No active client with the slug "${slug}".`)
  let failed = 0
  for (const c of list) {
    console.log(c.name)
    const seo = await runGroup(c, SEO, !c.analyticsSyncedAt)
    if (seo.ran) await db.update(clients).set({ analyticsError: seo.error, ...(seo.ok ? { analyticsSyncedAt: new Date() } : {}) }).where(eq(clients.id, c.id))
    const ads = await runGroup(c, ADS, !c.adsSyncedAt)
    if (ads.ran) await db.update(clients).set({ adsError: ads.error, ...(ads.ok ? { adsSyncedAt: new Date() } : {}) }).where(eq(clients.id, c.id))
    if (seo.error || ads.error) failed++
  }
  if (process.env.SHEETS_SYNC === 'on' && want('sheets')) {
    try {
      const r = await syncSheets({ write: true, only: slug })
      console.log(`Sheets: ${r.added} new deliverables, ${r.updated} updated (${r.statusChanged} status changes)${r.keptHubEdits ? `, ${r.keptHubEdits} edited in the hub kept` : ''}.`)
    } catch (e) { console.log(`Sheets failed: ${e instanceof Error ? e.message : e}`); reportError(e, 'sheets'); failed++ }
  }
  if (process.env.SHEETS_SYNC === 'on' && process.env.DOCS_FROM && want('docs')) {
    try {
      const r = await syncDocs({ write: true, from: process.env.DOCS_FROM, only: slug })
      console.log(`Docs: ${r.read} read, ${r.updated} deliverables updated${r.keptHubEdits ? ` (${r.keptHubEdits} edited in the hub: only empty fields)` : ''}${r.failed.length ? `, ${r.failed.length} couldn't be opened` : ''}.`)
    } catch (e) { console.log(`Docs failed: ${e instanceof Error ? e.message : e}`); reportError(e, 'docs'); failed++ }
  }
  if (want('publish')) {
    try {
      const n = await publishDue(db, dayIn(0), { clientId: slug ? list[0]?.id : undefined })
      console.log(`Publishing: ${n} scheduled deliverable${n === 1 ? '' : 's'} reached ${n === 1 ? 'its' : 'their'} date and ${n === 1 ? 'is' : 'are'} marked published.`)
    } catch (e) { console.log(`Publishing failed: ${e instanceof Error ? e.message : e}`); reportError(e, 'publish'); failed++ }
  }
  console.log(`Done: ${list.length} clients, ${failed} with errors.`)
  if (failed) reportWarning('Nightly pull: some pulls failed (see the clients\' Connections pages)', { failed, clients: list.length })
  return failed
}

monitored(main)
  .then((failed) => { process.exitCode = failed ? 1 : 0 })
  .catch((e) => { console.error(e); reportError(e, 'nightly'); process.exitCode = 1 })
  .finally(async () => { await flushReports(); await pg.end() })
