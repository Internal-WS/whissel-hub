// The numbers a monthly SEO report shows (src/lib/docflow.ts saves them on the report when it's started or refreshed, so
// they don't move while it's in QA). Plain module (no server-only), so the seed can make sample reports with it.
import { and, asc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { analyticsDaily, contentItems, gbpDaily, type ReportFigures } from '../db/schema'
import { SEO_KINDS } from './format'
import { addMonths, itemName } from './seo'

type Db = Pick<PostgresJsDatabase<typeof schema>, 'select'>
const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((a, x) => a + (Number(x) || 0), 0)
async function searchTotals(db: Db, clientId: string, start: string, end: string) {
  const rows = await db.select().from(analyticsDaily).where(and(eq(analyticsDaily.clientId, clientId), gte(analyticsDaily.day, start), lt(analyticsDaily.day, end)))
  const gsc = rows.filter((r) => r.clicks != null || r.impressions != null), ga = rows.filter((r) => r.organicSessions != null)
  const ai = rows.filter((r) => r.aiVisibility != null), ranked = gsc.filter((r) => r.position != null && r.impressions)
  const weight = sum(ranked.map((r) => r.impressions))
  return {
    clicks: sum(gsc.map((r) => r.clicks)), impressions: sum(gsc.map((r) => r.impressions)),
    position: weight ? Math.round((sum(ranked.map((r) => r.position! * r.impressions!)) / weight) * 10) / 10 : null,
    sessions: ga.length ? sum(ga.map((r) => r.organicSessions)) : null,
    keyEvents: rows.some((r) => r.organicKeyEvents != null) ? Math.round(sum(rows.map((r) => r.organicKeyEvents)) * 10) / 10 : null,
    aiVisibility: ai.length ? Math.round((sum(ai.map((r) => r.aiVisibility)) / ai.length) * 10) / 10 : null,
    days: gsc.length, sessionDays: ga.length,
  }
}
async function gbpTotals(db: Db, clientId: string, start: string, end: string) {
  const rows = await db.select().from(gbpDaily).where(and(eq(gbpDaily.clientId, clientId), gte(gbpDaily.day, start), lt(gbpDaily.day, end)))
  if (!rows.length) return undefined
  return { views: sum(rows.map((r) => r.searchViews + r.mapsViews)), calls: sum(rows.map((r) => r.calls)), directions: sum(rows.map((r) => r.directions)), websiteClicks: sum(rows.map((r) => r.websiteClicks)), days: new Set(rows.map((r) => r.day)).size }
}
// the numbers a report shows for one month (and the month before, to compare): Search Console, GA4 and AIclicks from
// the nightly pull, Business Profile, and the SEO work that went live that month (Toronto dates)
export async function reportFigures(db: Db, clientId: string, month: string): Promise<ReportFigures> {
  const next = addMonths(month, 1), prev = addMonths(month, -1)
  const [search, searchPrev, gbp, gbpPrev, live] = await Promise.all([
    searchTotals(db, clientId, month, next), searchTotals(db, clientId, prev, month), gbpTotals(db, clientId, month, next), gbpTotals(db, clientId, prev, month),
    db.select({ kind: contentItems.kind, keyword: contentItems.keyword, title: contentItems.title, slot: contentItems.slot, period: contentItems.period, liveUrl: contentItems.liveUrl }).from(contentItems)
      .where(and(eq(contentItems.clientId, clientId), inArray(contentItems.kind, SEO_KINDS), inArray(contentItems.status, ['published', 'optimized']),
        sql`(${contentItems.publishedAt} at time zone 'America/Toronto')::date >= ${month}::date`, sql`(${contentItems.publishedAt} at time zone 'America/Toronto')::date < ${next}::date`))
      .orderBy(asc(contentItems.publishedAt)).limit(200),
  ])
  return { month, madeAt: new Date().toISOString(), search, searchPrev, gbp, gbpPrev, live: live.map((i) => ({ kind: i.kind, name: itemName(i), url: i.liveUrl })) }
}
