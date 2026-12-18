// GA4 → analytics_daily (organic sessions and key events per day) and report_monthly 'ga4' (the marketing report).
// The monthly SEO report's numbers come from seoMonth.ts, through runGa4.
import { sql } from 'drizzle-orm'
import { analyticsDaily, reportMonthly, type ReportData } from '../db/schema'
import { db, getJson, dayIn, daysBetween, monthRange, num, round, chunks, type Client } from './common'
import { googleToken } from './google'

type Raw = { rows?: { dimensionValues?: { value: string }[]; metricValues: { value: string }[] }[] }
const metrics = (...names: string[]) => names.map((name) => ({ name }))
const toDay = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` // GA4 dates are YYYYMMDD

export async function runGa4(property: string, body: object) {
  const token = await googleToken('https://www.googleapis.com/auth/analytics.readonly')
  const r = await getJson<Raw>(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return (r.rows ?? []).map((row) => ({ d: (row.dimensionValues ?? []).map((v) => v.value), m: row.metricValues.map((v) => num(v.value)) }))
}
const run = runGa4

export async function syncGa4(c: Client, days: number, months: string[]) {
  const p = c.ga4Property!, start = dayIn(days), end = dayIn(1)
  const rows = await run(p, {
    dateRanges: [{ startDate: start, endDate: end }], dimensions: [{ name: 'date' }], metrics: metrics('sessions', 'keyEvents'), limit: 100000,
    dimensionFilter: { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: 'Organic Search' } } },
  })
  // GA4 leaves out days with nothing; those are real zeros
  const got = new Map(rows.map((r) => [toDay(r.d[0]), r.m]))
  const values = daysBetween(start, end).map((day) => ({ clientId: c.id, day, organicSessions: got.get(day)?.[0] ?? 0, organicKeyEvents: got.get(day)?.[1] ?? 0 }))
  for (const part of chunks(values)) {
    await db.insert(analyticsDaily).values(part)
      .onConflictDoUpdate({ target: [analyticsDaily.clientId, analyticsDaily.day], set: { organicSessions: sql`excluded.organic_sessions`, organicKeyEvents: sql`excluded.organic_key_events` } })
  }

  for (const month of months) {
    const range = monthRange(month)
    if (range) await monthReport(c, month, range)
  }
  return `${rows.length} days with organic visits, ${months.length} month reports`
}

async function monthReport(c: Client, month: string, [startDate, endDate]: [string, string]) {
  const p = c.ga4Property!, dateRanges = [{ startDate, endDate }]
  const [tot, daily, channels, campaigns, active] = await Promise.all([
    run(p, { dateRanges, metrics: metrics('sessions', 'keyEvents', 'totalUsers', 'newUsers', 'activeUsers') }),
    run(p, { dateRanges, dimensions: [{ name: 'date' }], metrics: metrics('totalUsers', 'sessions', 'keyEvents'), orderBys: [{ dimension: { dimensionName: 'date' } }] }),
    run(p, { dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: metrics('totalUsers'), orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }] }),
    run(p, { dateRanges, dimensions: [{ name: 'sessionCampaignName' }], metrics: metrics('totalUsers', 'sessions', 'userEngagementDuration', 'keyEvents'), orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 25 }),
    run(p, { dateRanges: [{ startDate: endDate, endDate }], metrics: metrics('active28DayUsers') }),
  ])
  const t = tot[0]?.m ?? []
  const series = (i: number): [string, number][] => daily.map((r) => [toDay(r.d[0]), r.m[i]])
  const data: ReportData = {
    kpis: { sessions: t[0] ?? 0, conversions: t[1] ?? 0, users: t[2] ?? 0, new_users: t[3] ?? 0, active_users: t[4] ?? 0, active_28d: active[0]?.m[0] ?? 0 },
    daily: { total_users: series(0), sessions: series(1), key_events: series(2) },
    channels: channels.map((r) => [r.d[0], r.m[0]]),
    campaigns: campaigns.map((r) => ({ name: r.d[0], users: r.m[0], sessions: r.m[1], engagement_s: r.m[1] ? round(r.m[2] / r.m[1], 0) : 0, key_events: r.m[3] })),
  }
  await db.insert(reportMonthly).values({ clientId: c.id, month, source: 'ga4', data })
    .onConflictDoUpdate({ target: [reportMonthly.clientId, reportMonthly.month, reportMonthly.source], set: { data, syncedAt: new Date() } })
}
