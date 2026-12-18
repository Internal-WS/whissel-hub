// Search Console → analytics_daily (clicks, impressions, position per day) and page_metrics (per page, last 28 days).
// The monthly SEO report's numbers come from seoMonth.ts, through gscQuery.
import { eq, sql } from 'drizzle-orm'
import { analyticsDaily, pageMetrics } from '../db/schema'
import { pageKeyOf } from '../lib/seo'
import { db, getJson, dayIn, shift, round, chunks, type Client } from './common'
import { googleToken } from './google'

export type GscRow = { keys?: string[]; clicks: number; impressions: number; position: number }
type Row = GscRow & { keys: string[] }

export async function gscQuery(site: string, body: object): Promise<GscRow[]> {
  const token = await googleToken('https://www.googleapis.com/auth/webmasters.readonly')
  const r = await getJson<{ rows?: GscRow[] }>(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return r.rows ?? []
}
const query = (site: string, body: object) => gscQuery(site, body) as Promise<Row[]>

export async function syncGsc(c: Client, days: number) {
  const site = c.gscSite!
  const daily = await query(site, { startDate: dayIn(days), endDate: dayIn(1), dimensions: ['date'], rowLimit: 25000 })
  for (const part of chunks(daily)) {
    await db.insert(analyticsDaily)
      .values(part.map((r) => ({ clientId: c.id, day: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: round(r.position) })))
      .onConflictDoUpdate({ target: [analyticsDaily.clientId, analyticsDaily.day], set: { clicks: sql`excluded.clicks`, impressions: sql`excluded.impressions`, position: sql`excluded.position` } })
  }

  // per page: the last 28 days Search Console has (its data runs 2–3 days behind)
  const end = daily.at(-1)?.keys[0] ?? dayIn(3), start = shift(end, -27)
  const pages = await query(site, { startDate: start, endDate: end, dimensions: ['page'], rowLimit: 5000 })
  // http/https and www variants share one key: add them up, position weighted by impressions
  const byKey = new Map<string, { page: string; clicks: number; impressions: number; posSum: number }>()
  for (const r of pages) {
    const k = pageKeyOf(r.keys[0]), cur = byKey.get(k) ?? { page: r.keys[0], clicks: 0, impressions: 0, posSum: 0 }
    cur.clicks += r.clicks; cur.impressions += r.impressions; cur.posSum += r.position * r.impressions
    byKey.set(k, cur)
  }
  await db.transaction(async (tx) => {
    await tx.delete(pageMetrics).where(eq(pageMetrics.clientId, c.id))
    for (const part of chunks([...byKey])) {
      await tx.insert(pageMetrics).values(part.map(([pageKey, p]) => ({
        clientId: c.id, pageKey, page: p.page, clicks: p.clicks, impressions: p.impressions,
        position: p.impressions ? round(p.posSum / p.impressions) : null, periodStart: start, periodEnd: end,
      })))
    }
  })
  return `${daily.length} days, ${byKey.size} pages`
}
