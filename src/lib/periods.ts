// Analytics periods and what each is compared with. Shared by SEO Hub → Clients (Analytics view) and a client's Analytics tab.
// Numbers run to yesterday (Toronto time); a month still in progress is compared with the same days of the other month.
import { addMonths, mParam, thisMonth, toPeriod, torontoDay } from './seo'

export const PERIODS = [
  ['m', 'Month vs previous month'],
  ['my', 'Month vs same month last year'],
  ['90', 'Last 90 days'],
  ['90y', 'Last 90 days vs last year'],
  ['365', 'Last 365 days'],
] as const
export type PeriodKey = (typeof PERIODS)[number][0] | '28'
export type Range = { start: string; end: string }
export type Period = { key: PeriodKey; month: string; cur: Range; prev: Range; label: string; monthly: boolean }

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const span = (r: Range) => Math.round((Date.parse(r.end) - Date.parse(r.start)) / 864e5)
const lastDay = (month: string) => shift(addMonths(month, 1), -1)
const yearBack = (d: string) => { const y = `${+d.slice(0, 4) - 1}${d.slice(4)}`; return y.endsWith('02-29') ? y.replace('02-29', '02-28') : y }
const md = (d: string) => `${MN[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`
// "Nov 2026", "Dec 1–9, 2026" or "Sep 11 – Dec 9, 2026"
const rangeLabel = (r: Range, month?: string) => {
  if (month && r.start === month && r.end === lastDay(month)) return `${MN[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}`
  if (r.start.slice(0, 7) === r.end.slice(0, 7)) return `${md(r.start)}–${+r.end.slice(8, 10)}, ${r.end.slice(0, 4)}`
  return `${md(r.start)}${r.start.slice(0, 4) !== r.end.slice(0, 4) ? `, ${r.start.slice(0, 4)}` : ''} – ${md(r.end)}, ${r.end.slice(0, 4)}`
}

export const periodKey = (p: string | undefined, fallback: PeriodKey): PeriodKey =>
  p === '28' || PERIODS.some(([k]) => k === p) ? (p as PeriodKey) : fallback

export function resolvePeriod(p: string | undefined, m: string | undefined, fallback: PeriodKey = 'm'): Period {
  const key = periodKey(p, fallback), yesterday = shift(torontoDay(), -1)
  const month = [toPeriod(m) ?? thisMonth(), thisMonth()].sort()[0] // no future months

  if (key === 'm' || key === 'my') {
    const cur = { start: month, end: [lastDay(month), yesterday].sort()[0] }
    const pm = key === 'm' ? addMonths(month, -1) : addMonths(month, -12)
    // a month in progress is compared with the same number of days
    const prev = { start: pm, end: cur.end === lastDay(month) ? lastDay(pm) : [shift(pm, span(cur)), lastDay(pm)].sort()[0] }
    return { key, month, cur, prev, monthly: true, label: cur.end < cur.start ? `${rangeLabel({ start: month, end: lastDay(month) }, month)}: no finished days yet` : `${rangeLabel(cur, month)} vs ${rangeLabel(prev, pm)}` }
  }
  const days = key === '28' ? 28 : key === '365' ? 365 : 90
  const cur = { start: shift(yesterday, -(days - 1)), end: yesterday }
  const prev = key === '90y' ? { start: yearBack(cur.start), end: yearBack(cur.end) } : { start: shift(cur.start, -days), end: shift(cur.start, -1) }
  return { key, month, cur, prev, monthly: false, label: `${rangeLabel(cur)} vs ${rangeLabel(prev)}` }
}

// the query string for a period (leaves out defaults)
export const periodQuery = (per: Period, extra: Record<string, string> = {}, fallback: PeriodKey = 'm') => {
  const q = new URLSearchParams(extra)
  if (per.key !== fallback) q.set('p', per.key)
  if (per.monthly && per.month !== thisMonth()) q.set('m', mParam(per.month))
  return q.size ? `?${q}` : ''
}

// totals for a range of analytics_daily rows: sums for counts, the average for position (null = no numbers)
type Day = { day: string; clicks: number | null; impressions: number | null; position: number | null; organicSessions: number | null; organicKeyEvents: number | null }
export function totals(rows: Day[], r: Range) {
  const inR = rows.filter((x) => x.day >= r.start && x.day <= r.end)
  const vals = (f: (x: Day) => number | null) => inR.map(f).filter((v): v is number => v != null)
  const sum = (f: (x: Day) => number | null) => { const v = vals(f); return v.length ? v.reduce((a, b) => a + b, 0) : null }
  const avg = (f: (x: Day) => number | null) => { const v = vals(f); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
  return {
    clicks: sum((x) => x.clicks), impressions: sum((x) => x.impressions), position: avg((x) => x.position),
    sessions: sum((x) => x.organicSessions), leads: sum((x) => x.organicKeyEvents),
    daily: inR.filter((x) => x.clicks != null).map((x): [string, number] => [x.day, x.clicks!]),
  }
}
