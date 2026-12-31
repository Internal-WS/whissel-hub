// Sample data for local development: the client list, team logins, pipeline, onboarding and made-up numbers.
// Run with `pnpm db:seed` on an empty database (it refuses to run if clients already exist).
// Never run against the live database: the numbers are invented.
import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { and, eq, isNotNull } from 'drizzle-orm'
import * as s from '../src/db/schema'
import { hashPassword } from '../src/lib/password'
import { makePassword } from '../src/lib/loginRules'
import { presetAccess, type PageAccess } from '../src/lib/access'
import { reportFigures } from '../src/lib/reportData'
import { addMonths, thisMonth } from '../src/lib/seo'

type SeedClient = {
  slug: string; name: string; website: string | null; logo: string | null; types: { kind: string; target?: number | null }[]
  gsc: string | null; ga4: string | null; gads: string | null; meta: string | null; tt: string | null; drive: string | null
  seoAppr: boolean | null; mktAppr: boolean | null; report: boolean | null; tier: 'low' | 'mid' | 'high' | null; stage: string | null
}
type SeedDeal = { name: string; website: string | null; contact_name: string | null; contact_email: string | null; services: string[]; tier: 'low' | 'mid' | 'high' | null
  stage: 'prospect' | 'pitched' | 'onboarding' | 'active' | 'lost'; pitched_on: string | null; signed_on: string | null; onboarded_on: string | null; lost_on: string | null; lost_reason: string | null; notes: string | null }
type SeedStep = { section: string; title: string; details: string | null; owner: 'team' | 'client'; due: string | null; sort: number; answer: string | null; done_at: string | null }

const data = JSON.parse(readFileSync(new URL('./seed-data.json', import.meta.url), 'utf8')) as { clients: SeedClient[]; deals: SeedDeal[]; onboarding: SeedStep[] }
const MKT = ['ad', 'landing', 'video', 'graphic']
const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
const db = drizzle(sql, { schema: s })

// small repeatable random numbers so every seed looks the same
let seed = 42
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)
const iso = (d: Date) => d.toISOString().slice(0, 10)

async function main() {
  const existing = await db.select({ id: s.clients.id }).from(s.clients).limit(1)
  if (existing.length) { console.log('Clients already exist: not seeding.'); return }

  // every sample login gets the same password: SEED_PASSWORD if set, otherwise a random one printed at the end
  const password = process.env.SEED_PASSWORD || makePassword((n) => randomBytes(n))
  const passwordHash = await hashPassword(password), signedIn = { passwordHash, lastLoginAt: new Date() }
  // what every team member could do before page access (migration 0014 gives existing team members the same)
  const asBefore: PageAccess = { clients: 'view', onboarding: 'edit', strategy: 'edit', calendar: 'edit', content: 'edit', gbp: 'edit', images: 'edit', qa: 'edit_signoff', approvals: 'edit', publishing: 'edit', analytics: 'edit', marketing: 'edit' }
  const team = await db.insert(s.users).values([
    { name: 'Jaden', email: 'jaden@whisselstrategies.com', username: 'jaden', agencyRole: 'super_admin', ...signedIn },
    { name: 'Mark', email: 'mark@whisselstrategies.com', username: 'mark', agencyRole: 'team', pageAccess: presetAccess('management'), ...signedIn },
    { name: 'Diego', email: 'diego@whisselstrategies.com', username: 'diego', agencyRole: 'team', marketingReviewer: true, pageAccess: asBefore, ...signedIn },
    { name: 'Alex', email: 'alex@whisselstrategies.com', username: 'alex', agencyRole: 'team', pageAccess: presetAccess('management'), ...signedIn },
  ]).returning()
  const [jaden, mark] = team
  // who does each SEO check (Agency Hub → Workflows): Mark does QA2, Jaden Final QA; QA1 stays anyone with QA sign-off
  // except the writer
  await db.update(s.workflowSteps).set({ owner: { rule: 'users', users: [mark.id] } }).where(eq(s.workflowSteps.key, 'qa2'))
  await db.update(s.workflowSteps).set({ owner: { rule: 'users', users: [jaden.id] } }).where(eq(s.workflowSteps.key, 'final_qa'))

  const today = new Date()
  for (const c of data.clients) {
    const [row] = await db.insert(s.clients).values({
      slug: c.slug, name: c.name, website: c.website, logoUrl: c.logo, contentTypes: c.types.map((t) => ({ kind: t.kind, ...(t.target ? { target: t.target } : {}) })),
      seoClientApproval: c.seoAppr !== false, marketingClientApproval: c.mktAppr !== false, reportInPortal: !!c.report,
      gscSite: c.gsc, ga4Property: c.ga4, googleAdsCustomer: c.gads, metaAdAccount: c.meta, tiktokAdvertiserId: c.tt, driveFolderId: c.drive,
      analyticsSyncedAt: c.gsc ? today : null, adsSyncedAt: c.gads || c.meta ? today : null,
    }).returning()

    const stage = (c.stage === 'onboarding' ? 'onboarding' : 'active') as 'onboarding' | 'active'
    const services = [c.types.some((t) => !MKT.includes(t.kind)) && 'seo', c.types.some((t) => MKT.includes(t.kind)) && 'marketing'].filter(Boolean) as string[]
    await db.insert(s.pipelineDeals).values({ name: c.name, website: c.website, services, tier: c.tier, stage, clientId: row.id, ownerId: jaden.id,
      signedOn: stage === 'onboarding' ? iso(new Date(today.getTime() - 6 * 864e5)) : null, onboardedOn: stage === 'active' ? iso(new Date(today.getTime() - (30 + Math.floor(rnd() * 300)) * 864e5)) : null })

    if (stage === 'onboarding') {
      await db.insert(s.onboardingSteps).values(data.onboarding.map((x) => ({ clientId: row.id, section: x.section, title: x.title, details: x.details, owner: x.owner,
        due: x.due, sort: x.sort, answer: x.answer, answeredAt: x.answer ? new Date(x.done_at || today) : null, doneAt: x.done_at ? new Date(x.done_at) : null,
        assigneeId: x.owner === 'team' ? (x.sort % 20 ? mark.id : jaden.id) : null })))
    }

    // deliverables: last month (mostly live), this month (in progress), next month (being written)
    await seedDeliverables(row, c.types, team)

    // 70 days of made-up numbers (covers last month for the report)
    const days = Array.from({ length: 70 }, (_, i) => iso(new Date(today.getTime() - (i + 1) * 864e5)))
    if (c.gsc) {
      const base = 10 + rnd() * 60
      await db.insert(s.analyticsDaily).values(days.map((day, i) => ({ clientId: row.id, day, clicks: Math.round(base * (0.8 + rnd() * 0.4) * (i < 28 ? 1.08 : 1)), impressions: Math.round(base * 30 * (0.8 + rnd() * 0.4)),
        position: Number((12 + rnd() * 10).toFixed(1)), organicSessions: c.ga4 ? Math.round(base * 1.4 * (0.8 + rnd() * 0.4)) : null, organicKeyEvents: c.ga4 ? Math.round(rnd() * 4) : null })))
    }
    await seedSeoMonths(row.id, c)
    for (const [platform, linked] of [['google', c.gads], ['meta', c.meta]] as const) {
      if (!linked) continue
      const spend = 20 + rnd() * 60, ads = 2 + Math.floor(rnd() * 8)
      await db.insert(s.adMetricsDaily).values(days.map((day) => ({ clientId: row.id, platform, day, spend: Number((spend * (0.7 + rnd() * 0.6)).toFixed(2)), impressions: Math.round(spend * 90 * (0.7 + rnd() * 0.6)),
        clicks: Math.round(spend * 1.6 * (0.7 + rnd() * 0.6)), conversions: Number((rnd() * 3).toFixed(1)), conversionValue: c.slug === 'pro-north-medical' && platform === 'google' ? Number((spend * (2 + rnd() * 3)).toFixed(2)) : 0, activeAds: ads,
        landingPageViews: platform === 'meta' ? Math.round(spend * 1.1 * (0.7 + rnd() * 0.6)) : 0, calls: platform === 'google' ? Math.round(rnd() * 3) : 0 })))
    }
    if (c.gads || c.meta) await seedMarketing(row)
  }

  // prospects, pitches and lost deals that aren't clients
  await db.insert(s.pipelineDeals).values(data.deals.map((d) => ({ name: d.name, website: d.website, contactName: d.contact_name, contactEmail: d.contact_email, services: d.services, tier: d.tier, stage: d.stage,
    pitchedOn: d.pitched_on, signedOn: d.signed_on, onboardedOn: d.onboarded_on, lostOn: d.lost_on, lostReason: d.lost_reason, notes: d.notes, ownerId: jaden.id })))

  // a sample client login on one account
  const [client] = await db.insert(s.users).values({ name: 'Sam Lee', email: 'sam@example.com', username: 'sam', ...signedIn }).returning()
  const k1 = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, 'k1speed') })
  if (k1) await db.insert(s.clientMembers).values({ clientId: k1.id, userId: client.id, role: 'approver' })
  // Sam also approves for Cottage Vacations (two accounts, so the portal shows the account switcher), which shares its report and leads
  const cv = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, 'cottage-vacations') })
  if (cv) { await db.insert(s.clientMembers).values({ clientId: cv.id, userId: client.id, role: 'approver' }); await db.update(s.clients).set({ reportInPortal: true, leadsInPortal: true }).where(eq(s.clients.id, cv.id)) }
  // a client still onboarding: their portal shows only the onboarding checklist until their steps are done
  const ob = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, 'northside-physio') })
  if (ob) { const [pat] = await db.insert(s.users).values({ name: 'Pat Morgan', email: 'pat@example.com', username: 'pat', passwordHash, mustChangePassword: true }).returning(); await db.insert(s.clientMembers).values({ clientId: ob.id, userId: pat.id, role: 'approver' }) }
  // a viewer: can see K1 Speed but not approve
  const [viewer] = await db.insert(s.users).values({ name: 'Chris Viewer', email: 'chris@example.com', username: 'chris', ...signedIn }).returning()
  if (k1) await db.insert(s.clientMembers).values({ clientId: k1.id, userId: viewer.id, role: 'viewer' })

  await seedTasks(team)
  await seedStrategy(team)
  await seedImages(team, client.id)
  await seedReports(team)
  console.log(`Seeded ${data.clients.length} clients, ${data.deals.length} other pipeline deals and ${team.length + 3} logins.`)
  console.log(`Sign in as jaden (super admin), mark or alex (management access), diego, sam or chris (client logins); pat must choose a new password.`)
  if (!process.env.SEED_PASSWORD) console.log(`Their password: ${password}`)
}


// ───────────────────────────── SEO Hub sample deliverables, QA history, tasks and strategy
type User = typeof s.users.$inferSelect
type Client = typeof s.clients.$inferSelect
const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)]
const monthOf = (n: number) => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1)) }
const dayIn = (m: string, k: number, n: number) => { const y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1, last = new Date(y, mo + 1, 0).getDate(); return iso(new Date(y, mo, Math.max(1, Math.min(last, Math.round(((k + 0.5) / n) * last))))) }
const slugify = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const CITIES = ['Mississauga', 'Vaughan', 'Oakville', 'Burlington', 'Markham', 'Brampton', 'Richmond Hill', 'Pickering', 'Hamilton', 'Etobicoke', 'Scarborough', 'North York']
const TOPICS: Record<string, string[]> = {
  blog: ['how to choose the right {s}', '{s} cost guide', 'questions to ask before hiring {s}', 'signs you need {s}', '{s} checklist for homeowners', 'common {s} mistakes', 'what to expect from {s}', '{s} tips for winter', 'is {s} worth it', 'best time of year for {s}', '{s} vs doing it yourself', 'how long does {s} take', 'first-timer guide to {s}', 'top questions about {s}', '{s} budget planning'],
  location: ['{s} {c}'], service: ['emergency {s}', 'commercial {s}', 'residential {s}', '{s} maintenance', '{s} installation', '{s} repair', '{s} inspection'],
  experience: ['birthday parties', 'corporate team building', 'date night ideas', 'school groups', 'holiday parties', 'bachelor parties'],
  industry: ['{s} for restaurants', '{s} for law firms', '{s} for dentists', '{s} for real estate', '{s} for contractors'],
  benefit: ['{s} for back pain', '{s} for posture', '{s} after surgery', '{s} for athletes'],
  product: ['{s} kit', 'premium {s}', '{s} starter pack', 'pro {s}'], collection: ['{s} collection', 'new {s} arrivals', '{s} bestsellers'],
  rental: ['lakefront {s}', 'family {s}', 'pet-friendly {s}', 'winter {s}'], owner: ['selling your {s}', '{s} management fees', 'buying a {s}'], area: ['{s} in {c}'],
}
const SERVICE: Record<string, string> = { k1speed: 'indoor go-karting', 'galaxy-plumbing': 'plumbing', 'cottage-vacations': 'cottage rental', 'axis-therapy': 'physiotherapy', 'pro-north-medical': 'medical supplies', 'motiv-pilates': 'pilates', 'legacy-garage-doors': 'garage door repair' }
const GBP = ['Book your next visit online in two minutes.', 'New this month: weekday specials for groups.', 'Holiday hours: we’re open every day except Dec 25.', 'Our team is hiring. Ask us about open roles.', 'Gift cards are back for the season.', 'Thank you for 500 five-star reviews!']
const WAITING_QA = ['Meta description is 190 characters; cut it under 160.', 'Add an internal link to the booking page.', 'The price in paragraph 3 is out of date.']
const CLIENT_ASK = ['Please mention our new location opening in March.', 'Can we use a different photo? This one is from 2019.', 'Swap the call to action to “Book a free consult”.']

function article(kw: string, client: string) {
  const T = kw.replace(/^./, (x) => x.toUpperCase())
  return `${T} comes up in almost every conversation we have with customers, so here is a straight answer from the ${client} team.\n\n## What to look for\n\n- Clear, upfront pricing with no surprise fees\n- People who answer the phone and show up on time\n- Real reviews from customers near you\n\n## How ${client} does it\n\nWe keep it simple: one visit to understand what you need, a written quote, and a date that works for you. **Most jobs are booked within a week.**\n\n## Questions people ask\n\n### How much does it cost?\n\nIt depends on the size of the job, but most customers spend less than they expected. Ask us for a [free quote](https://example.com/contact).\n\n### How soon can you start?\n\nUsually within 5 business days.\n\n> Tip: book early in the season, when there is more choice of dates.\n\nReady to talk? Call us or book online today.`
}

async function seedDeliverables(c: Client, types: { kind: string; target?: number | null }[], team: User[]) {
  const [jaden, mark, diego, alex] = team
  const now = new Date(), svc = SERVICE[c.slug] ?? c.name.split(' ')[0].toLowerCase() + ' services', site = (c.website ?? `https://${c.slug}.com`).replace(/\/$/, '')
  const months: [number, string[]][] = [[-2, ['published', 'published', 'published']], [-1, ['published', 'published', 'published', 'scheduled', 'published']],
    [0, ['planned', 'ready', 'drafting', 'peer_qa', 'internal_qa', 'internal_qa', 'final_qa', 'qa_failed', 'client_review', 'changes_requested', 'approved', 'approved', 'scheduled', 'published', 'published']],
    [1, ['planned', 'planned', 'drafting', 'drafting', 'peer_qa', 'internal_qa', 'final_qa', 'client_review', 'approved']]]
  const usedKw = new Set<string>()
  for (const t of types) {
    const mk = MKT.includes(t.kind), pool = TOPICS[t.kind] ?? TOPICS.blog
    for (const [off, statuses] of months) {
      const m = monthOf(off), n = t.kind === 'gbp' ? 4 : Math.max(2, Math.min(t.target || 3, off < 0 ? 4 : 8))
      for (let k = 0; k < n; k++) {
        const status = pick(statuses)
        let kw = ''
        for (let tries = 0; tries < 12 && (!kw || usedKw.has(kw)); tries++) kw = mk ? `${pick(MK_NAMES[t.kind])} ${pick(SEASON)}${tries > 3 ? ` ${k + 1}` : ''}` : pick(pool).replace('{s}', svc).replace('{c}', pick(CITIES)) + ((t.kind === 'blog' && rnd() < 0.5) || tries > 4 ? ` ${pick(CITIES)}` : '')
        usedKw.add(kw)
        const live = ['published', 'optimized'].includes(status), written = !['planned', 'ready'].includes(status), planned = dayIn(m, k, n)
        // live pieces went out on or before today
        const date = live && planned > iso(now) ? iso(new Date(now.getTime() - (1 + (k % 5)) * 864e5)) : planned
        // marketing has one QA step (Diego): QA1 and Final QA don't apply
        if (mk) { await seedCreative(c, t.kind, status === 'final_qa' ? 'client_review' : status === 'peer_qa' ? 'internal_qa' : status, m, date, kw, site, team); continue }
        const title = t.kind === 'gbp' ? null : kw.replace(/(^|\s)\S/g, (x) => x.toUpperCase())
        const [it] = await db.insert(s.contentItems).values({
          clientId: c.id, kind: t.kind, status, period: m, slot: t.kind === 'gbp' ? k + 1 : null,
          keyword: t.kind === 'gbp' ? null : kw, title, category: t.kind === 'gbp' ? pick(['Services', 'Offer', 'Update', 'Event']) : t.kind === 'blog' ? 'Guides' : null,
          body: t.kind === 'gbp' ? `${pick(GBP)} ${c.name} serves ${pick(CITIES)} and the GTA. Tap below to learn more.` : written ? `Aim for 1,200 words. Mention ${pick(CITIES)} and link to the booking page.` : null,
          cta: t.kind === 'gbp' ? pick(['Book', 'Learn more', 'Call now']) : null,
          content: t.kind !== 'gbp' && written ? article(kw, c.name) : null,
          // blogs carry the search intent chosen when they were planned; Ready to write ones were approved by Jaden
          intent: t.kind === 'blog' ? pick(['informational', 'informational', 'commercial', 'transactional']) : null,
          ...(status === 'ready' ? { approvedAt: new Date(now.getTime() - 864e5), approvedBy: jaden.id } : {}),
          metaTitle: t.kind !== 'gbp' && written ? `${title} | ${c.name}`.slice(0, 60) : null,
          metaDescription: t.kind !== 'gbp' && written ? `Everything you need to know about ${kw}: costs, timing and what to expect, from the ${c.name} team. Book a free quote today.` : null,
          urlSlug: t.kind === 'gbp' ? null : slugify(kw), linkedUrl: t.kind === 'gbp' ? site : null,
          liveUrl: live || status === 'scheduled' ? (t.kind === 'gbp' ? null : `${site}/${slugify(kw)}/`) : null,
          indexStatus: live ? pick(['indexed', 'indexed', 'indexed', 'pending', 'not_indexed']) : 'unknown',
          publishDate: ['approved', 'scheduled'].includes(status) && rnd() < 0.6 ? date : live ? date : status === 'scheduled' ? date : off >= 0 && rnd() < 0.5 ? date : null,
          publishedAt: live ? new Date(`${date}T16:00:00Z`) : null,
          createdBy: alex.id, createdAt: new Date(now.getTime() - (40 - off * 10) * 864e5), updatedAt: new Date(now.getTime() - Math.floor(rnd() * 6) * 864e5),
        }).returning()
        // the trail it took to get here: Alex writes, Diego does QA1, Mark QA2, Jaden Final QA
        const at = (h: number) => new Date(now.getTime() - h * 3600e3)
        await db.insert(s.itemEvents).values({ itemId: it.id, type: 'created', byUser: alex.id, createdAt: it.createdAt })
        const later = ['client_review', 'changes_requested', 'approved', 'scheduled', 'published', 'optimized'], past = (l: string[]) => [...l, ...later].includes(status)
        if (past(['peer_qa', 'internal_qa', 'final_qa', 'qa_failed'])) await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'drafting', toStatus: 'peer_qa', byUser: alex.id, via: 'team', createdAt: at(144) })
        if (past(['internal_qa', 'final_qa', 'qa_failed'])) {
          await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: diego.id, stage: 'qa1', passed: true, createdAt: at(120) })
          await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'peer_qa', toStatus: 'internal_qa', byUser: diego.id, via: 'qa1', createdAt: at(120) })
        }
        if (past(['final_qa'])) {
          await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: mark.id, stage: 'qa2', passed: true, createdAt: at(96) })
          await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'internal_qa', toStatus: 'final_qa', byUser: mark.id, via: 'qa2', createdAt: at(96) })
        }
        if (past([])) {
          await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: jaden.id, stage: 'final_qa', passed: true, createdAt: at(72) })
          await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'final_qa', toStatus: c.seoClientApproval ? 'client_review' : 'approved', byUser: jaden.id, via: 'final_qa', createdAt: at(72) })
        }
        if (status === 'qa_failed') {
          const why = pick(WAITING_QA)
          await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: mark.id, stage: 'qa2', passed: false, comment: why, createdAt: at(20) })
          await db.insert(s.comments).values({ itemId: it.id, clientId: c.id, userId: mark.id, author: 'Mark', body: `QA2: ${why}`, internal: true, createdAt: at(20) })
          await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'internal_qa', toStatus: 'qa_failed', byUser: mark.id, via: 'qa2', createdAt: at(20) })
        }
        if (status === 'changes_requested') {
          const why = pick(CLIENT_ASK)
          await db.insert(s.approvals).values({ itemId: it.id, clientId: c.id, decision: 'changes_requested', comment: why, createdAt: at(30) })
          await db.insert(s.comments).values({ itemId: it.id, clientId: c.id, author: 'Client', body: why, internal: false, createdAt: at(30) })
          await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'client_review', toStatus: 'changes_requested', via: 'review', createdAt: at(30) })
        }
        if (['approved', 'scheduled', 'published', 'optimized'].includes(status) && c.seoClientApproval) await db.insert(s.approvals).values({ itemId: it.id, clientId: c.id, decision: 'approved', createdAt: at(48) })
        if (live && it.liveUrl) {
          const imp = Math.round(200 + rnd() * 4000)
          await db.insert(s.pageMetrics).values({ clientId: c.id, pageKey: it.liveUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').toLowerCase(), page: it.liveUrl, clicks: Math.round(imp * (0.01 + rnd() * 0.05)), impressions: imp,
            position: Number((4 + rnd() * 20).toFixed(1)), periodStart: iso(new Date(now.getTime() - 28 * 864e5)), periodEnd: iso(new Date(now.getTime() - 864e5)) }).onConflictDoNothing()
        }
      }
    }
  }
}

const MK_NAMES: Record<string, string[]> = {
  ad: ['Book a free consult', 'New client offer', 'Gift card promo', 'Weekday special', 'Holiday campaign', 'Retargeting: site visitors', 'Brand awareness', 'Last-minute booking'],
  landing: ['Free consult offer', 'Holiday gift cards', 'New client special', 'Group bookings', 'Spring open house'],
  video: ['Meet the team reel', 'Customer story', 'Behind the scenes', 'How it works explainer', 'FAQ short'],
  graphic: ['Holiday hours post', 'Review highlight', 'Offer story', 'Team spotlight', 'Event announcement', 'Tip of the week'],
}
const SEASON = ['Dec', 'Winter', 'Q1', 'Jan', 'Feb', 'Spring']
const PLATFORM: Record<string, string[]> = { ad: ['Meta (Facebook & Instagram)', 'Google Search', 'Meta (Facebook & Instagram)'], video: ['Instagram Reels', 'TikTok', 'YouTube Shorts'], graphic: ['Social post', 'Story', 'Ad creative'] }

// one marketing deliverable and the QA trail it took (Diego, then the client)
async function seedCreative(c: Client, kind: string, status: string, m: string, date: string, name: string, site: string, team: User[]) {
  const [, , diego, alex] = team, now = new Date(), live = ['published', 'optimized'].includes(status), written = status !== 'planned'
  const slug = slugify(name), page = `${site}/lp/${slug}/`
  const [it] = await db.insert(s.contentItems).values({
    clientId: c.id, kind, status, period: m, keyword: name,
    title: kind === 'ad' ? `${name.split(' ').slice(0, 3).join(' ')} at ${c.name}`.slice(0, 40) : kind === 'landing' ? name : kind === 'graphic' ? `${name}: see you soon` : name,
    category: PLATFORM[kind] ? pick(PLATFORM[kind]) : null, cta: kind === 'ad' ? pick(['Learn more', 'Book now', 'Get quote']) : kind === 'graphic' ? '1080 × 1350' : null,
    body: written ? (kind === 'ad' ? `Looking for a team you can trust? ${c.name} makes it easy. Book this week and we’ll take care of the rest.` : `Keep it short and upbeat. Use the brand colours and end with a clear way to book.`) : null,
    content: kind === 'video' && written ? 'Scene 1: wide shot of the team (on screen: “Meet the crew”)\nScene 2: close-ups at work\nScene 3: logo and “Book today”' : kind === 'landing' && written ? article(name, c.name) : null,
    metaDescription: written && kind !== 'landing' ? (kind === 'ad' ? 'Friendly local team. Fast quotes.' : `${name} from ${c.name}. Tap to learn more.`) : null,
    urlSlug: kind === 'landing' ? `lp/${slug}` : null, linkedUrl: kind === 'ad' ? `${site}/lp/${slugify(pick(MK_NAMES.landing))}/` : null,
    docUrl: written ? 'https://drive.google.com/drive/folders/sample' : null, liveUrl: live ? (kind === 'landing' ? page : kind === 'ad' ? null : 'https://www.instagram.com/p/sample/') : null,
    publishDate: ['approved', 'scheduled'].includes(status) || live ? date : null, publishedAt: live ? new Date(`${date}T16:00:00Z`) : null, createdBy: alex.id,
  }).returning()
  const at = (h: number) => new Date(now.getTime() - h * 3600e3)
  if (['client_review', 'changes_requested', 'approved', 'scheduled', 'published', 'optimized'].includes(status)) {
    await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'drafting', toStatus: 'internal_qa', byUser: alex.id, via: 'team', createdAt: at(100) })
    await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: diego.id, stage: 'marketing', passed: true, createdAt: at(80) })
    await db.insert(s.statusLog).values({ itemId: it.id, fromStatus: 'internal_qa', toStatus: 'client_review', byUser: diego.id, via: 'marketing', createdAt: at(80) })
  }
  if (status === 'qa_failed') {
    await db.insert(s.qaReviews).values({ itemId: it.id, clientId: c.id, reviewerId: diego.id, stage: 'marketing', passed: false, comment: 'Headline is over the limit for Meta. Trim it.', createdAt: at(10) })
    await db.insert(s.comments).values({ itemId: it.id, clientId: c.id, userId: diego.id, author: 'Diego', body: 'Marketing QA: Headline is over the limit for Meta. Trim it.', internal: true, createdAt: at(10) })
  }
  if (status === 'changes_requested') await db.insert(s.approvals).values({ itemId: it.id, clientId: c.id, decision: 'changes_requested', comment: 'Can we try a brighter photo?', createdAt: at(30) })
}

// ads running now, last month's report numbers, and leads (all invented)
const FIRST = ['Alex', 'Jordan', 'Sam', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Jamie', 'Avery', 'Quinn', 'Drew', 'Parker']
const LAST = ['Smith', 'Brown', 'Wilson', 'Martin', 'Lee', 'Clark', 'Walker', 'Young', 'King', 'Scott']
async function seedMarketing(c: Client) {
  const site = (c.website ?? `https://${c.slug}.com`).replace(/\/$/, ''), now = new Date()
  const landings = await db.select({ liveUrl: s.contentItems.liveUrl }).from(s.contentItems).where(and(eq(s.contentItems.clientId, c.id), eq(s.contentItems.kind, 'landing'), isNotNull(s.contentItems.liveUrl)))
  for (const [platform, linked] of [['google', c.googleAdsCustomer], ['meta', c.metaAdAccount]] as const) {
    if (!linked) continue
    const ads = Array.from({ length: 3 + Math.floor(rnd() * 5) }, (_, k) => {
      const spend = Number((60 + rnd() * 900).toFixed(2)), impressions = Math.round(spend * (60 + rnd() * 80)), clicks = Math.round(impressions * (0.008 + rnd() * 0.03)), conversions = Number((clicks * (0.02 + rnd() * 0.08)).toFixed(1))
      return { id: `${platform}-${k}`, name: `${pick(MK_NAMES.ad)}${platform === 'google' ? ' · search' : ' · feed'}`, line2: platform === 'google' ? 'Responsive search ad' : pick(['Image', 'Video', 'Carousel']), campaign: pick(['Always on', 'Holiday push', 'Lead gen', 'Retargeting']),
        url: landings.length && rnd() < 0.6 ? pick(landings).liveUrl! : site, spend, impressions, clicks, ctr: impressions ? (clicks / impressions) * 100 : 0, cpc: clicks ? spend / clicks : 0, conversions, value: c.slug === 'pro-north-medical' && platform === 'google' ? Number((spend * 3.4).toFixed(2)) : 0 }
    })
    await db.insert(s.adsCurrent).values({ clientId: c.id, platform, data: { ads } })
  }
  // last month's report
  const m = monthOf(-1)
  if (c.metaAdAccount) await db.insert(s.reportMonthly).values({ clientId: c.id, month: m, source: 'meta', data: { kpis: { spend: Math.round(800 + rnd() * 2000), purchases: 0, impressions: Math.round(80000 + rnd() * 90000), unique_ctr: Number((1 + rnd() * 2).toFixed(2)), cpm: Number((8 + rnd() * 9).toFixed(2)), lpv: Math.round(600 + rnd() * 900) },
    ads: Array.from({ length: 5 }, () => ({ name: pick(MK_NAMES.ad), clicks: Math.round(100 + rnd() * 800), impressions: Math.round(5000 + rnd() * 40000), cpc: Number((0.4 + rnd() * 1.6).toFixed(2)), ctr: Number((0.8 + rnd() * 2).toFixed(2)), lpv: Math.round(50 + rnd() * 500), purchases: 0 })) } })
  if (c.googleAdsCustomer) await db.insert(s.reportMonthly).values({ clientId: c.id, month: m, source: 'google', data: { kpis: {},
    ads: Array.from({ length: 4 }, () => { const cost = Number((100 + rnd() * 800).toFixed(2)), conv = Number((2 + rnd() * 20).toFixed(2)), clicks = Math.round(80 + rnd() * 500); return { name: pick(MK_NAMES.ad), line2: 'Responsive search ad', cpc: Number((cost / clicks).toFixed(2)), clicks, conversions: conv, conv_rate: Number(((conv / clicks) * 100).toFixed(2)), cost, cost_per_conv: Number((cost / conv).toFixed(2)), impressions: clicks * 18, value: 0 } }) } })
  const mdays = Array.from({ length: new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate() }, (_, i) => `${m.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)
  await db.insert(s.reportMonthly).values({ clientId: c.id, month: m, source: 'ga4', data: {
    kpis: { users: Math.round(1500 + rnd() * 3000), sessions: Math.round(2500 + rnd() * 4000), conversions: Math.round(40 + rnd() * 90), active_28d: Math.round(2000 + rnd() * 3000), new_users: Math.round(1200 + rnd() * 2000), active_users: Math.round(1500 + rnd() * 3000) },
    channels: [['Organic Search', Math.round(900 + rnd() * 900)], ['Paid Social', Math.round(400 + rnd() * 600)], ['Paid Search', Math.round(300 + rnd() * 500)], ['Direct', Math.round(200 + rnd() * 400)], ['Referral', Math.round(50 + rnd() * 150)]],
    campaigns: Array.from({ length: 4 }, () => ({ name: pick(['Always on', 'Holiday push', 'Lead gen', 'Retargeting', '(organic)']), users: Math.round(100 + rnd() * 900), sessions: Math.round(150 + rnd() * 1200), engagement_s: Math.round(30 + rnd() * 120), key_events: Number((5 + rnd() * 40).toFixed(2)) })),
    daily: { total_users: mdays.map((d) => [d, Math.round(50 + rnd() * 120)]), key_events: mdays.map((d) => [d, Math.round(rnd() * 6)]) },
  } })
  // leads for some clients (names and emails are invented)
  if (!['legacy-garage-doors', 'cottage-vacations', 'axis-therapy', 'shinetek-detailing'].includes(c.slug)) return
  await db.update(s.clients).set({ leadsEnabled: true }).where(eq(s.clients.id, c.id))
  const rows = Array.from({ length: 30 + Math.floor(rnd() * 30) }, () => {
    const first = pick(FIRST), last = pick(LAST), spam = rnd() < 0.08, days = Math.floor(rnd() * 120)
    return { clientId: c.id, receivedAt: new Date(now.getTime() - days * 864e5 - rnd() * 864e5), name: spam ? 'xKqLmPvRtNzW' : `${first} ${last}`, email: `${first}.${last}${Math.floor(rnd() * 90)}@example.com`.toLowerCase(), phone: `555-01${String(Math.floor(rnd() * 100)).padStart(2, '0')}`,
      message: spam ? 'We can get your business ranking higher on Google with our SEO backlinks package.' : pick(['Looking for a quote for next month.', 'Do you have availability this week?', 'Can someone call me back about pricing?', 'Interested in the offer from your ad.']),
      fields: pick<Record<string, string>>([{ 'Best time': 'Evenings' }, { City: pick(CITIES) }, {}]), source: pick(['website', 'meta', 'meta', 'google', 'call']), campaign: pick(['Lead gen', 'Holiday push', null]),
      status: spam ? 'new' : days > 20 ? pick(['contacted', 'booked', 'won', 'lost', 'contacted']) : pick(['new', 'new', 'contacted', 'booked']), spamGuess: spam }
  })
  await db.insert(s.leads).values(rows)
}

async function seedTasks(team: User[]) {
  const [jaden, mark, diego, alex] = team, cl = await db.select().from(s.clients).limit(6)
  const d = (n: number) => iso(new Date(Date.now() + n * 864e5))
  await db.insert(s.tasks).values([
    { title: 'Add images to the December blogs', clientId: cl[0]?.id, assigneeId: alex.id, due: d(2), status: 'doing', createdBy: jaden.id },
    { title: 'Fix the broken links Search Console flagged', clientId: cl[1]?.id, assigneeId: mark.id, due: d(-1), createdBy: jaden.id, notes: '3 pages return 404. List is in the Search Console coverage report.' },
    { title: 'Write the Q1 keyword plan', clientId: cl[0]?.id, assigneeId: jaden.id, due: d(9), createdBy: jaden.id },
    { title: 'Ask the client for new team photos', clientId: cl[2]?.id, assigneeId: alex.id, due: d(0), createdBy: mark.id },
    { title: 'Request indexing for the new location pages', clientId: cl[3]?.id, assigneeId: mark.id, due: d(4), createdBy: jaden.id },
    { title: 'Set up the GBP posting schedule for January', clientId: cl[4]?.id, assigneeId: null, due: d(12), createdBy: jaden.id },
    { title: 'Monthly report call', clientId: cl[1]?.id, assigneeId: jaden.id, status: 'done', doneAt: new Date(Date.now() - 2 * 864e5), createdBy: jaden.id },
    { title: 'Update the service area list', clientId: cl[5]?.id, assigneeId: diego.id, status: 'done', doneAt: new Date(Date.now() - 864e5), createdBy: mark.id },
  ])
}

async function seedStrategy(team: User[]) {
  const [jaden, mark] = team
  for (const slug of ['k1speed', 'galaxy-plumbing']) {
    const c = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, slug) })
    if (!c) continue
    const secs = await db.insert(s.strategySections).values([
      { clientId: c.id, position: 0, title: 'Goals for the next 6 months', body: '- Grow clicks from Google by **30%**\n- Rank on page 1 for the main service in every city we serve\n- Turn more visits into bookings with clearer calls to action', updatedBy: jaden.id },
      { clientId: c.id, position: 1, title: 'Who we’re writing for', body: '## Main audiences\n\n1. Parents planning a birthday or a family day out\n2. Office managers booking team events\n3. Adults looking for a date night or a night out\n\nWrite in a friendly, upbeat voice. Short paragraphs. Always end with a way to book.', updatedBy: jaden.id },
      { clientId: c.id, position: 2, title: 'Keyword themes', body: '| Theme | Example searches | Pages |\n|---|---|---|\n| Location | go karting Mississauga | Location pages |\n| Occasions | birthday party ideas Toronto | Blogs, experience pages |\n| Groups | team building GTA | Experience pages |', updatedBy: mark.id },
      { clientId: c.id, position: 3, title: 'Internal notes', body: 'Competitors are publishing 8–10 posts a month. Keep 15 a month through Q1.', clientVisible: false, updatedBy: jaden.id },
    ]).returning()
    await db.insert(s.strategyComments).values([
      { sectionId: secs[1].id, clientId: c.id, authorName: 'Sam Lee', fromTeam: false, body: 'Can we add seniors’ groups as an audience? They book weekday mornings.' },
      { sectionId: secs[0].id, clientId: c.id, authorId: jaden.id, authorName: 'Jaden', fromTeam: true, body: 'Updated the goals after our call on the 3rd.', resolvedAt: new Date(), resolvedBy: jaden.id },
    ])
    // the strategy's workflow (stage 3): K1 Speed's version 1 is approved and locked; Galaxy Plumbing's is waiting for QA2
    const locked = slug === 'k1speed', [, , diego, alex] = team, ago = (days: number) => new Date(Date.now() - days * 864e5)
    const [round] = await db.insert(s.strategyRounds).values({
      clientId: c.id, round: 1, status: locked ? 'approved' : 'internal_qa', workflowId: STRATEGY_FLOW, workflowVersion: 1,
      sections: secs.map((x) => ({ id: x.id, title: x.title, body: x.body, clientVisible: x.clientVisible })),
      submittedBy: alex.id, submittedAt: ago(20), lockedAt: locked ? ago(6) : null, createdBy: alex.id,
    }).returning()
    await db.insert(s.workflowLog).values([
      { fromStatus: 'drafting', toStatus: 'peer_qa', byUser: alex.id, byName: 'Alex', createdAt: ago(20) },
      { fromStatus: 'peer_qa', toStatus: 'internal_qa', step: 'qa1', passed: true, byUser: diego.id, byName: 'Diego', createdAt: ago(18) },
      ...(locked ? [
        { fromStatus: 'internal_qa', toStatus: 'final_qa', step: 'qa2', passed: true, byUser: mark.id, byName: 'Mark', createdAt: ago(15) },
        { fromStatus: 'final_qa', toStatus: 'client_review', step: 'final_qa', passed: true, byUser: jaden.id, byName: 'Jaden', createdAt: ago(12) },
        { fromStatus: 'client_review', toStatus: 'approved', step: 'client', passed: true, byName: 'Sam Lee', note: 'Looks good. Thanks for adding the seniors’ groups.', createdAt: ago(6) },
      ] : []),
    ].map((l) => ({ subject: 'strategy', subjectId: round.id, clientId: c.id, ...l })))
  }
}

// 13 months of made-up numbers for the monthly SEO report (seo_monthly; the real ones come from src/jobs/seoMonth.ts),
// growing a little each month; this month's are partial
async function seedSeoMonths(clientId: string, c: SeedClient) {
  const site = (c.website ?? `https://${c.slug}.example`).replace(/\/$/, ''), name = c.name.toLowerCase()
  const terms = ['', 'near me', 'services', 'cost', 'reviews', 'hours', 'contact', 'prices', 'open now', 'location']
  for (let k = 12; k >= 0; k--) {
    const month = addMonths(thisMonth(), -k), grow = 1 + (12 - k) * 0.04
    const days = k ? new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate() : Math.max(1, new Date().getDate() - 1)
    const r = (base: number) => Math.round(base * grow * (0.85 + rnd() * 0.3) * (days / 30))
    if (c.gsc) {
      const clicks = r(900), impressions = r(30000), bands = { '1-3': r(40), '4-10': r(90), '11-20': r(120), '21-50': r(200), '51-100': r(160) }
      const data: s.GscMonth = {
        days, totals: { clicks, impressions, position: Number((14 - (12 - k) * 0.3 + rnd()).toFixed(1)) }, queries: Object.values(bands).reduce((a, b) => a + b, 0) + r(30), bands,
        topQueries: terms.map((t, i) => ({ query: `${name} ${t}`.trim(), clicks: Math.round((clicks * 0.3) / (i + 1)), impressions: Math.round((impressions * 0.05) / (i + 1)), position: Number((1 + i * 1.4 + rnd()).toFixed(1)) })),
        topPages: ['/', '/services', '/about', '/contact', '/blog'].map((path, i) => ({ page: `${site}${path}`, clicks: Math.round((clicks * 0.4) / (i + 1)), impressions: Math.round((impressions * 0.3) / (i + 1)), position: Number((3 + i * 2 + rnd()).toFixed(1)), topQuery: `${name} ${terms[i]}`.trim() })),
      }
      await db.insert(s.seoMonthly).values({ clientId, month, source: 'gsc', data })
    }
    if (c.ga4) {
      const sessions = r(2400), users = Math.round(sessions * 0.8)
      const split = [['Organic Search', 0.46], ['Direct', 0.24], ['Referral', 0.1], ['Organic Social', 0.09], ['Paid Search', 0.07], ['Email', 0.04]] as const
      const data: s.Ga4Month = {
        days, totals: { sessions, users, newUsers: Math.round(users * 0.75), views: Math.round(sessions * 2.1), engaged: Math.round(sessions * 0.62), engagementSec: sessions * 70, events: sessions * 9, keyEvents: Math.round(sessions * 0.03) },
        channels: split.map(([ch, f]) => { const n = Math.round(sessions * f); return { name: ch, sessions: n, users: Math.round(n * 0.8), newUsers: Math.round(n * 0.6), engaged: Math.round(n * 0.62), engagementSec: n * 70, views: Math.round(n * 2.1), keyEvents: Math.round(n * 0.03) } }),
        devices: [['Mobile', 0.64], ['Desktop', 0.33], ['Tablet', 0.03]].map(([d, f]) => ({ name: d as string, sessions: Math.round(sessions * (f as number)), users: Math.round(users * (f as number)) })),
        pages: ['/', '/services', '/contact', '/about', '/blog'].map((page, i) => ({ page, sessions: Math.round((sessions * 0.35) / (i + 1)), views: Math.round((sessions * 0.6) / (i + 1)), engaged: Math.round((sessions * 0.2) / (i + 1)), engagementSec: Math.round((sessions * 20) / (i + 1)), keyEvents: Math.round((sessions * 0.01) / (i + 1)) })),
        events: [{ name: 'form_submit', count: r(40), users: r(35) }, { name: 'phone_click', count: r(30), users: r(26) }],
        ai: [{ source: 'ChatGPT', sessions: r(20), engaged: r(14), engagementSec: r(1500), keyEvents: r(2) }, { source: 'Perplexity', sessions: r(4), engaged: r(3), engagementSec: r(300), keyEvents: 0 }],
      }
      await db.insert(s.seoMonthly).values({ clientId, month, source: 'ga4', data })
    }
  }
}

// monthly SEO reports (stage 3), last month's: K1 Speed's is in their portal and sent; Galaxy Plumbing's is with QA1
const STRATEGY_FLOW = '00000000-0000-4000-a000-000000000004', REPORT_FLOW = '00000000-0000-4000-a000-000000000005'
async function seedReports(team: User[]) {
  const [jaden, mark, diego, alex] = team, month = addMonths(thisMonth(), -1), ago = (days: number) => new Date(Date.now() - days * 864e5)
  for (const slug of ['k1speed', 'galaxy-plumbing']) {
    const c = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, slug) })
    if (!c) continue
    const done = slug === 'k1speed'
    const [r] = await db.insert(s.seoReports).values({
      clientId: c.id, month, status: done ? 'published' : 'peer_qa', workflowId: REPORT_FLOW, workflowVersion: 1, figures: await reportFigures(db, c.id, month), figuresAt: ago(5),
      commentary: '## The short version\n\nClicks from Google grew again, mostly from the new location pages. Calls from the Business Profile held steady.\n\n## What we did\n\n- Published the new blogs and location pages listed above\n- Fixed the page titles Google was cutting short\n\n## Next month\n\n- Two more location pages\n- Ask happy customers for reviews after each visit',
      notes: { gsc: 'More search terms reached the first page this month, mostly from the new location pages.', next: '- Two more location pages\n- Refresh the three oldest blogs' },
      submittedBy: mark.id, submittedAt: ago(4), publishedAt: done ? ago(2) : null, sentAt: done ? ago(1) : null, sentBy: done ? alex.id : null, createdBy: mark.id, updatedBy: mark.id,
    }).returning()
    await db.insert(s.workflowLog).values([
      { fromStatus: null, toStatus: 'drafting', note: 'Started', byUser: mark.id, byName: 'Mark', createdAt: ago(5) },
      { fromStatus: 'drafting', toStatus: 'peer_qa', byUser: mark.id, byName: 'Mark', createdAt: ago(4) },
      ...(done ? [
        { fromStatus: 'peer_qa', toStatus: 'internal_qa', step: 'qa1', passed: true, byUser: diego.id, byName: 'Diego', createdAt: ago(3.5) },
        { fromStatus: 'internal_qa', toStatus: 'final_qa', step: 'qa2', passed: true, byUser: mark.id, byName: 'Mark', createdAt: ago(3) },
        { fromStatus: 'final_qa', toStatus: 'published', step: 'final_qa', passed: true, byUser: jaden.id, byName: 'Jaden', createdAt: ago(2) },
        { fromStatus: 'published', toStatus: 'published', note: 'Marked as sent to the client', byUser: alex.id, byName: 'Alex', createdAt: ago(1) },
      ] : []),
    ].map((l) => ({ subject: 'report', subjectId: r.id, clientId: c.id, ...l })))
  }
}

// sample photos for the image library: plain coloured pictures made on the spot (no real photos), a few tags,
// one client upload nobody has tagged yet, and two of them on a deliverable
async function seedImages(team: User[], clientUserId: string) {
  const { default: sharp } = await import('sharp')
  const { saveLibraryFile } = await import('../src/lib/library')
  const c = await db.query.clients.findFirst({ where: (t, { eq }) => eq(t.slug, 'k1speed') })
  if (!c) return
  const tags = await db.insert(s.imageTags).values(['Track', 'Karts', 'Events', 'Team'].map((name, sort) => ({ clientId: c.id, name, sort }))).returning()
  const samples: { colour: string; desc: string; alt?: string; tags: number[]; fromClient?: boolean }[] = [
    { colour: '#ff7a1a', desc: 'Main track from the viewing deck', alt: 'Indoor go-kart track with orange barriers', tags: [0] },
    { colour: '#2a6fdb', desc: 'Row of electric karts at the start line', alt: 'Electric go-karts lined up at the start', tags: [1] },
    { colour: '#1f9d6b', desc: 'Birthday party room set up', tags: [2] },
    { colour: '#8b3fd1', desc: 'Staff photo at the front desk', alt: 'K1 Speed staff smiling at the front desk', tags: [3] },
    { colour: '#d63a3a', desc: 'Corporate group after a race', tags: [2, 3] },
    { colour: '#d9a404', desc: 'New photos from the weekend league', tags: [], fromClient: true },
  ]
  const ids: string[] = []
  for (const x of samples) {
    const buf = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: x.colour } }).jpeg().toBuffer()
    const saved = await saveLibraryFile(db, c.id, buf, { uploadedBy: x.fromClient ? clientUserId : team[0].id })
    const [img] = await db.insert(s.libraryImages).values({ clientId: c.id, ...saved, originalName: `${x.desc.toLowerCase().replace(/\W+/g, '-')}.jpg`, description: x.desc, altText: x.alt ?? null,
      fromClient: !!x.fromClient, uploadedBy: x.fromClient ? clientUserId : team[0].id }).returning()
    ids.push(img.id)
    if (x.tags.length) await db.insert(s.libraryImageTags).values(x.tags.map((t) => ({ imageId: img.id, tagId: tags[t].id })))
  }
  const blog = await db.query.contentItems.findFirst({ where: (t, { and, eq }) => and(eq(t.clientId, c.id), eq(t.kind, 'blog')) })
  if (blog) await db.insert(s.contentImages).values([{ itemId: blog.id, imageId: ids[0], altText: samples[0].alt, featured: true, sort: 1 }, { itemId: blog.id, imageId: ids[1], sort: 2 }])
}

main().then(() => sql.end()).catch(async (e) => { console.error(e); await sql.end(); process.exit(1) })
