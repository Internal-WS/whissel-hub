// The monthly SEO report's numbers → seo_monthly, one row per client, month and source:
//   ga4: sessions, users, engagement, channels, devices, landing pages, key events and visits from AI assistants
//   gsc: clicks, impressions, position, the keywords Google showed the site for at least 10 times (by position) and the top keywords and pages
//   gbp: the search terms people used to find the Business Profile (Google gives these once the month is over)
// The nightly pull refreshes this month and last month; a client's first pull, or --months=N, goes back further.
// src/lib/reportData.ts turns these rows into a report's numbers.
import { seoMonthly, GSC_BANDS, type Ga4Month, type GscMonth, type GscBands, type GbpMonth } from '../db/schema'
import { pageKeyOf } from '../lib/seo'
import { db, dayIn, monthRange, round, type Client } from './common'
import { runGa4 } from './ga4'
import { gscQuery, type GscRow } from './gsc'
import { gbpKeywords } from './gbp'

export type SeoSource = 'ga4' | 'gsc' | 'gbp'

export async function syncSeoMonths(c: Client, source: SeoSource, months: string[]) {
  let n = 0
  for (const month of months) {
    const range = monthRange(month)
    if (!range) continue
    let data: Ga4Month | GscMonth | GbpMonth
    if (source === 'ga4') data = await ga4Month(c.ga4Property!, range)
    else if (source === 'gsc') data = await gscMonth(c.gscSite!, range)
    else {
      if (month >= dayIn(0).slice(0, 7) + '-01') continue // the month isn't over: Google has no search terms for it yet
      const k = await gbpKeywords(c, month), own = Object.entries(k.byLocation)
      data = { keywords: k.all.slice(0, 50), ...(own.length > 1 ? { locations: Object.fromEntries(own.map(([loc, list]) => [loc, list.slice(0, 25)])) } : {}) }
    }
    await db.insert(seoMonthly).values({ clientId: c.id, month, source, data })
      .onConflictDoUpdate({ target: [seoMonthly.clientId, seoMonthly.month, seoMonthly.source], set: { data, syncedAt: new Date() } })
    n++
  }
  return `${n} month${n === 1 ? '' : 's'} for the SEO report`
}

const daysIn = ([start, end]: [string, string]) => Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1

// ---- GA4 ----
const metrics = (...names: string[]) => names.map((name) => ({ name }))
const bySessions = [{ metric: { metricName: 'sessions' }, desc: true }]
// visits from AI assistants, by where GA4 says the session came from
const AI_SOURCES = 'chatgpt|openai|perplexity|claude\\.ai|gemini\\.google|bard\\.google|copilot\\.microsoft|copilot\\.cloud|deepseek|grok\\.com|meta\\.ai|you\\.com|phind|poe\\.com|mistral\\.ai'
const AI_NAMES: [RegExp, string][] = [[/chatgpt|openai/, 'ChatGPT'], [/perplexity/, 'Perplexity'], [/claude/, 'Claude'], [/gemini|bard/, 'Gemini'],
  [/copilot/, 'Copilot'], [/deepseek/, 'DeepSeek'], [/grok/, 'Grok'], [/meta\.ai/, 'Meta AI'], [/you\.com/, 'You.com'], [/phind/, 'Phind'], [/poe\.com/, 'Poe'], [/mistral/, 'Mistral']]
const aiName = (source: string) => AI_NAMES.find(([re]) => re.test(source.toLowerCase()))?.[1] ?? source
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const real = (name: string | undefined) => !!name && name !== '(not set)' && name !== '(other)' // GA4's blanks and catch-all row

async function ga4Month(property: string, range: [string, string]): Promise<Ga4Month> {
  const dateRanges = [{ startDate: range[0], endDate: range[1] }]
  const [tot, channels, devices, pages, events, ai] = await Promise.all([
    runGa4(property, { dateRanges, metrics: metrics('sessions', 'totalUsers', 'newUsers', 'screenPageViews', 'engagedSessions', 'userEngagementDuration', 'eventCount', 'keyEvents') }),
    runGa4(property, { dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: metrics('sessions', 'totalUsers', 'newUsers', 'engagedSessions', 'userEngagementDuration', 'screenPageViews', 'keyEvents'), orderBys: bySessions, limit: 25 }),
    runGa4(property, { dateRanges, dimensions: [{ name: 'deviceCategory' }], metrics: metrics('sessions', 'totalUsers'), orderBys: bySessions, limit: 10 }),
    runGa4(property, { dateRanges, dimensions: [{ name: 'landingPage' }], metrics: metrics('sessions', 'screenPageViews', 'engagedSessions', 'userEngagementDuration', 'keyEvents'), orderBys: bySessions, limit: 12 }),
    runGa4(property, {
      dateRanges, dimensions: [{ name: 'eventName' }], metrics: metrics('keyEvents', 'totalUsers'), orderBys: [{ metric: { metricName: 'keyEvents' }, desc: true }], limit: 20,
      metricFilter: { filter: { fieldName: 'keyEvents', numericFilter: { operation: 'GREATER_THAN', value: { int64Value: '0' } } } },
    }),
    runGa4(property, {
      dateRanges, dimensions: [{ name: 'sessionSource' }], metrics: metrics('sessions', 'engagedSessions', 'userEngagementDuration', 'keyEvents'), orderBys: bySessions, limit: 50,
      dimensionFilter: { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'PARTIAL_REGEXP', value: AI_SOURCES } } },
    }),
  ])
  const t = tot[0]?.m ?? []
  // one assistant can arrive under several sources (chatgpt.com, chat.openai.com): add them up
  const assistants = new Map<string, Ga4Month['ai'][number]>()
  for (const r of ai) {
    const name = aiName(r.d[0]), cur = assistants.get(name) ?? { source: name, sessions: 0, engaged: 0, engagementSec: 0, keyEvents: 0 }
    cur.sessions += r.m[0]; cur.engaged += r.m[1]; cur.engagementSec += r.m[2]; cur.keyEvents += r.m[3]
    assistants.set(name, cur)
  }
  return {
    days: daysIn(range),
    totals: { sessions: t[0] ?? 0, users: t[1] ?? 0, newUsers: t[2] ?? 0, views: t[3] ?? 0, engaged: t[4] ?? 0, engagementSec: round(t[5] ?? 0, 0), events: t[6] ?? 0, keyEvents: t[7] ?? 0 },
    channels: channels.map((r) => ({ name: r.d[0], sessions: r.m[0], users: r.m[1], newUsers: r.m[2], engaged: r.m[3], engagementSec: round(r.m[4], 0), views: r.m[5], keyEvents: r.m[6] })),
    devices: devices.map((r) => ({ name: cap(r.d[0]), sessions: r.m[0], users: r.m[1] })),
    pages: pages.filter((r) => real(r.d[0])).slice(0, 10)
      .map((r) => ({ page: r.d[0], sessions: r.m[0], views: r.m[1], engaged: r.m[2], engagementSec: round(r.m[3], 0), keyEvents: r.m[4] })),
    events: events.filter((r) => real(r.d[0])).map((r) => ({ name: r.d[0], count: r.m[0], users: r.m[1] })),
    ai: [...assistants.values()].sort((a, b) => b.sessions - a.sessions),
  }
}

// ---- Search Console ----
const bandOf = (p: number): keyof GscBands | null => (p < 3.5 ? '1-3' : p < 10.5 ? '4-10' : p < 20.5 ? '11-20' : p < 50.5 ? '21-50' : p < 100.5 ? '51-100' : null)
// A keyword counts in the report once Google showed the site for it this many times in the month.
export const MIN_SHOWN = 10
const pos = (p: number | null | undefined) => (p == null || !isFinite(p) ? null : round(p, 1))

async function gscMonth(site: string, range: [string, string]): Promise<GscMonth> {
  const q = (body: object) => gscQuery(site, { startDate: range[0], endDate: range[1], ...body })
  const [tot, pageRows, pairs] = await Promise.all([
    q({}), // no dimensions: the whole site in one row (counts searches whose terms Google keeps private too)
    q({ dimensions: ['page'], rowLimit: 5000 }),
    q({ dimensions: ['page', 'query'], rowLimit: 25000 }),
  ])
  // every search term, 25,000 at a time (Google leaves out rare ones and stops at its own limit)
  const terms: GscRow[] = []
  for (let startRow = 0; startRow < 100_000; startRow += 25_000) {
    const part = await q({ dimensions: ['query'], rowLimit: 25_000, startRow })
    terms.push(...part)
    if (part.length < 25_000) break
  }
  // the keywords counted: shown at least MIN_SHOWN times in the month, so one-off wordings don't swell the counts
  const counted = terms.filter((r) => r.impressions >= MIN_SHOWN)
  const bands = Object.fromEntries(GSC_BANDS.map((b) => [b, 0])) as GscBands
  for (const r of counted) { const b = bandOf(r.position); if (b) bands[b]++ }

  // pages: http/https and www variants added up (position weighted by impressions), with the term that brought the most clicks
  const byKey = new Map<string, { page: string; clicks: number; impressions: number; posSum: number }>()
  for (const r of pageRows) {
    const url = r.keys?.[0] ?? '', k = pageKeyOf(url), cur = byKey.get(k) ?? { page: url.split(/[?#]/)[0], clicks: 0, impressions: 0, posSum: 0 }
    cur.clicks += r.clicks; cur.impressions += r.impressions; cur.posSum += r.position * r.impressions
    byKey.set(k, cur)
  }
  const topTerm = new Map<string, GscRow>()
  for (const r of pairs) {
    const k = pageKeyOf(r.keys?.[0]), best = topTerm.get(k)
    if (!best || r.clicks > best.clicks || (r.clicks === best.clicks && r.impressions > best.impressions)) topTerm.set(k, r)
  }
  const byClicks = <T extends { clicks: number; impressions: number }>(a: T, b: T) => b.clicks - a.clicks || b.impressions - a.impressions
  const t = tot[0]
  return {
    days: daysIn(range),
    totals: { clicks: t?.clicks ?? 0, impressions: t?.impressions ?? 0, position: pos(t?.position) },
    queries: counted.length,
    bands,
    topQueries: [...terms].sort(byClicks).slice(0, 10).map((r) => ({ query: r.keys?.[0] ?? '', clicks: r.clicks, impressions: r.impressions, position: pos(r.position) })),
    topPages: [...byKey].map(([k, p]) => ({ k, ...p })).sort(byClicks).slice(0, 10).map((p) => ({
      page: p.page, clicks: p.clicks, impressions: p.impressions, position: pos(p.impressions ? p.posSum / p.impressions : null), topQuery: topTerm.get(p.k)?.keys?.[1] ?? null,
    })),
  }
}
