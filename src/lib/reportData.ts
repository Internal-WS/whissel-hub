// The numbers a monthly SEO report shows (src/lib/docflow.ts saves them on the report when it's started or refreshed, so
// they don't move while it's in QA). Plain module (no server-only), so the seed can make sample reports with it.
//   GA4 and Search Console: that month and the month before, from seo_monthly (src/jobs/seoMonth.ts)
//   Search Console's search terms by position for up to 12 months, for the chart
//   Business Profile: gbp_daily added up (views on phones and computers, calls, directions, website clicks) and its search terms
//   the SEO work that went live that month (Toronto dates)
import { and, asc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { contentItems, gbpDaily, gbpLocationsCurrent, seoMonthly, type Ga4Month, type GbpMonth, type GbpTotals, type GscMonth, type ReportFigures } from '../db/schema'
import { SEO_KINDS } from './format'
import { addMonths, itemName } from './seo'

type Db = Pick<PostgresJsDatabase<typeof schema>, 'select'>
const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((a, x) => a + (Number(x) || 0), 0)

type GbpRow = typeof gbpDaily.$inferSelect
const gbpRows = (db: Db, clientId: string, start: string, end: string) =>
  db.select().from(gbpDaily).where(and(eq(gbpDaily.clientId, clientId), gte(gbpDaily.day, start), lt(gbpDaily.day, end)))
function gbpTotals(rows: GbpRow[]): GbpTotals | undefined {
  if (!rows.length) return undefined
  const searchMobile = sum(rows.map((r) => r.searchMobile)), mapsMobile = sum(rows.map((r) => r.mapsMobile))
  const search = sum(rows.map((r) => r.searchViews)), maps = sum(rows.map((r) => r.mapsViews))
  return {
    views: search + maps, calls: sum(rows.map((r) => r.calls)), directions: sum(rows.map((r) => r.directions)), websiteClicks: sum(rows.map((r) => r.websiteClicks)),
    bookings: sum(rows.map((r) => r.bookings)), searchMobile, searchDesktop: search - searchMobile, mapsMobile, mapsDesktop: maps - mapsMobile,
    days: new Set(rows.map((r) => r.day)).size,
  }
}

export async function reportFigures(db: Db, clientId: string, month: string): Promise<ReportFigures> {
  const next = addMonths(month, 1), prev = addMonths(month, -1)
  const [monthly, gbpNow, gbpBefore, places, live] = await Promise.all([
    db.select().from(seoMonthly).where(and(eq(seoMonthly.clientId, clientId), gte(seoMonthly.month, addMonths(month, -11)), lt(seoMonthly.month, next))),
    gbpRows(db, clientId, month, next), gbpRows(db, clientId, prev, month),
    db.select({ location: gbpLocationsCurrent.location, title: gbpLocationsCurrent.title, address: gbpLocationsCurrent.address }).from(gbpLocationsCurrent).where(eq(gbpLocationsCurrent.clientId, clientId)),
    db.select({ kind: contentItems.kind, keyword: contentItems.keyword, title: contentItems.title, slot: contentItems.slot, period: contentItems.period, liveUrl: contentItems.liveUrl }).from(contentItems)
      .where(and(eq(contentItems.clientId, clientId), inArray(contentItems.kind, SEO_KINDS), inArray(contentItems.status, ['published', 'optimized']),
        sql`(${contentItems.publishedAt} at time zone 'America/Toronto')::date >= ${month}::date`, sql`(${contentItems.publishedAt} at time zone 'America/Toronto')::date < ${next}::date`))
      .orderBy(asc(contentItems.publishedAt)).limit(200),
  ])
  const pick = <T,>(m: string, source: string) => monthly.find((r) => r.month === m && r.source === source)?.data as T | undefined
  const history = monthly.filter((r) => r.source === 'gsc').sort((a, b) => a.month.localeCompare(b.month))
    .map((r) => ({ month: r.month, queries: (r.data as GscMonth).queries, bands: (r.data as GscMonth).bands }))
  const gbpMonth = pick<GbpMonth>(month, 'gbp')
  // each location on its own, when there is more than one this month; named as on Google (and its street, when two share a name)
  const locs = [...new Set(gbpNow.map((r) => r.location))]
  const nameOf = (loc: string) => { const p = places.find((x) => x.location === loc), t = p?.title || 'A location'
    return places.filter((x) => x.title === p?.title).length > 1 && p?.address ? `${t} (${p.address.split(',')[0]})` : t }
  const gbpLocations = locs.length > 1 ? locs.map((loc) => ({
    location: loc, name: nameOf(loc), gbp: gbpTotals(gbpNow.filter((r) => r.location === loc))!, gbpPrev: gbpTotals(gbpBefore.filter((r) => r.location === loc)),
    keywords: gbpMonth?.locations?.[loc]?.slice(0, 15),
  })).sort((a, b) => b.gbp.views - a.gbp.views) : undefined
  return {
    month, madeAt: new Date().toISOString(),
    ga4: pick<Ga4Month>(month, 'ga4'), ga4Prev: pick<Ga4Month>(prev, 'ga4'),
    gsc: pick<GscMonth>(month, 'gsc'), gscPrev: pick<GscMonth>(prev, 'gsc'),
    gscHistory: history.length ? history : undefined,
    gbp: gbpTotals(gbpNow), gbpPrev: gbpTotals(gbpBefore),
    gbpKeywords: gbpMonth?.keywords.slice(0, 15),
    gbpLocations,
    live: live.map((i) => ({ kind: i.kind, name: itemName(i), url: i.liveUrl })),
  }
}
