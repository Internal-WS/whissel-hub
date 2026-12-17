// Read-only queries for the Agency Hub. Callers must check permissions first (lib/perm).
import 'server-only'
import { and, eq, gte, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { clients, pipelineDeals, clientMembers, contentItems, analyticsDaily, adMetricsDaily } from '@/db/schema'
import { isMkt } from './format'

const IN_PROGRESS = ['planned', 'drafting', 'needs_image', 'qa_failed', 'changes_requested', 'peer_qa', 'internal_qa', 'final_qa', 'client_review']
const iso = (d: Date) => d.toISOString().slice(0, 10)

export type ClientRow = Awaited<ReturnType<typeof clientOverview>>[number]

// every active client with its services, setup gaps, logins, ads running and pipeline tier
export async function clientOverview({ includeOnboarding = false } = {}) {
  const [list, deals, members, open, ads] = await Promise.all([
    db.select().from(clients).where(eq(clients.active, true)).orderBy(clients.name),
    db.select({ clientId: pipelineDeals.clientId, tier: pipelineDeals.tier, stage: pipelineDeals.stage, id: pipelineDeals.id }).from(pipelineDeals),
    db.select({ clientId: clientMembers.clientId, n: sql<number>`count(*)::int` }).from(clientMembers).groupBy(clientMembers.clientId),
    db.select({ clientId: contentItems.clientId, kind: contentItems.kind, n: sql<number>`count(*)::int` }).from(contentItems).where(inArray(contentItems.status, IN_PROGRESS)).groupBy(contentItems.clientId, contentItems.kind),
    // ads running = active ads on the latest day we have for each platform
    db.execute<{ client_id: string; platform: string; active_ads: number }>(sql`
      select distinct on (client_id, platform) client_id, platform, active_ads from ${adMetricsDaily} order by client_id, platform, day desc`),
  ])
  const dealOf = new Map(deals.filter((d) => d.clientId).map((d) => [d.clientId!, d]))
  return list
    .filter((c) => includeOnboarding || dealOf.get(c.id)?.stage !== 'onboarding')
    .map((c) => {
      const seo = c.contentTypes.filter((t) => !isMkt(t.kind)), mkt = c.contentTypes.filter((t) => isMkt(t.kind))
      const plats = [c.googleAdsCustomer && 'google', c.metaAdAccount && 'meta', c.tiktokAdvertiserId && 'tiktok'].filter(Boolean) as string[]
      const gaps = [
        ...(seo.length ? [!c.gscSite && 'Search Console', !c.ga4Property && 'GA4', !c.aiclicksDomain && 'AIclicks'] : []),
        ...(mkt.length ? [!plats.length && 'an ad account'] : []),
      ].filter(Boolean) as string[]
      const running = plats.map((p) => ({ platform: p, n: Number(ads.find((a) => a.client_id === c.id && a.platform === p)?.active_ads ?? 0) }))
      const inProgress = (mk: boolean) => open.filter((o) => o.clientId === c.id && isMkt(o.kind) === mk).reduce((a, o) => a + o.n, 0)
      return { c, seo, mkt, plats, gaps, running, deal: dealOf.get(c.id) ?? null, logins: members.find((m) => m.clientId === c.id)?.n ?? 0, seoOpen: inProgress(false), mktOpen: inProgress(true) }
    })
}

export async function onboardingClientCount() {
  const r = await db.select({ n: sql<number>`count(*)::int` }).from(pipelineDeals).where(and(eq(pipelineDeals.stage, 'onboarding'), sql`${pipelineDeals.clientId} is not null`))
  return r[0]?.n ?? 0
}

// last N days against the N days before, per client
export async function performance(days = 28) {
  const now = new Date(), start = new Date(now.getTime() - days * 864e5), prevStart = new Date(now.getTime() - 2 * days * 864e5)
  const cur = sql`day >= ${iso(start)}`, prev = sql`day >= ${iso(prevStart)} and day < ${iso(start)}`
  const seo = await db.select({
    clientId: analyticsDaily.clientId,
    clicks: sql<number>`sum(clicks) filter (where ${cur})::float`, clicksPrev: sql<number>`sum(clicks) filter (where ${prev})::float`,
    sessions: sql<number>`sum(organic_sessions) filter (where ${cur})::float`, sessionsPrev: sql<number>`sum(organic_sessions) filter (where ${prev})::float`,
    leads: sql<number>`sum(organic_key_events) filter (where ${cur})::float`, leadsPrev: sql<number>`sum(organic_key_events) filter (where ${prev})::float`,
    ai: sql<number>`avg(ai_visibility) filter (where ${cur})::float`, aiPrev: sql<number>`avg(ai_visibility) filter (where ${prev})::float`,
  }).from(analyticsDaily).where(gte(analyticsDaily.day, iso(prevStart))).groupBy(analyticsDaily.clientId)
  const ads = await db.select({
    clientId: adMetricsDaily.clientId,
    spend: sql<number>`sum(spend) filter (where ${cur})::float`, spendPrev: sql<number>`sum(spend) filter (where ${prev})::float`,
    conversions: sql<number>`sum(conversions) filter (where ${cur})::float`, value: sql<number>`sum(conversion_value) filter (where ${cur})::float`,
    clicks: sql<number>`sum(clicks) filter (where ${cur})::float`, impressions: sql<number>`sum(impressions) filter (where ${cur})::float`,
    currency: sql<string>`max(currency)`,
  }).from(adMetricsDaily).where(gte(adMetricsDaily.day, iso(prevStart))).groupBy(adMetricsDaily.clientId)
  return { seo: new Map(seo.map((r) => [r.clientId, r])), ads: new Map(ads.map((r) => [r.clientId, r])) }
}
