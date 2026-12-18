// Shared pieces for the nightly jobs: their own database connection (they run outside Next.js), fetch with readable errors, dates.
import 'dotenv/config'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from '../db/schema'

export const pg = postgres(process.env.DATABASE_URL!, { max: 4 })
export const db = drizzle(pg, { schema })
export type Client = typeof schema.clients.$inferSelect

// fetch JSON; on failure throw a short message (the API's own error text, never the request headers or tokens)
export async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(90_000) })
  const text = await r.text()
  if (!r.ok) {
    let msg = text
    try {
      const j = JSON.parse(text), e = Array.isArray(j) ? j[0]?.error : j.error
      msg = e?.details?.[0]?.errors?.[0]?.message || e?.message || e?.error_description || (typeof e === 'string' ? e : text)
    } catch { /* not JSON */ }
    throw new Error(`${r.status} ${String(msg).replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  return JSON.parse(text) as T
}

// dates as YYYY-MM-DD in Toronto time
export const dayIn = (daysAgo: number) => new Date(Date.now() - daysAgo * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
export const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
export const daysBetween = (start: string, end: string) => { const out: string[] = []; for (let d = start; d <= end; d = shift(d, 1)) out.push(d); return out }
// the first day of the last `n` months, oldest first, ending with this month
export const recentMonths = (n: number) => {
  const now = dayIn(0), y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7)) - 1
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - (n - 1 - i), 1)).toISOString().slice(0, 10))
}
// a month's date range, cut off at yesterday; null when the month has no finished days yet
export const monthRange = (month: string): [string, string] | null => {
  const last = shift(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10), -1)
  const end = [last, dayIn(1)].sort()[0]
  return end >= month ? [month, end] : null
}

export const num = (v: unknown) => (v == null || v === '' || !isFinite(Number(v)) ? 0 : Number(v))
export const round = (v: number, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp
export const chunks = <T>(list: T[], size = 500) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))
