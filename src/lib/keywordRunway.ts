// How many keywords each client has left to write, and how many months that lasts at their monthly targets: keywords
// planned for this month or later that nobody has started writing, plus topics in their strategy that aren't in the
// plan yet. GBP posts don't use keywords, so they're left out of both sides. Callers check permissions first.
import 'server-only'
import { and, gte, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, type ContentType } from '@/db/schema'
import { NOT_STARTED, normKw, thisMonth, toPeriod, typesFor } from './seo'
import { strategyToPlan } from './docflow'
import { strategyKeywords } from './strategyKeywords'

export const RUNWAY_WARN_MONTHS = 3

export type Runway = { clientId: string; perMonth: number; planned: number; strategy: number; left: number; months: number | null }

export async function keywordRunway(list: { id: string; contentTypes: ContentType[] }[]): Promise<Runway[]> {
  if (!list.length) return []
  const now = thisMonth(), ids = list.map((c) => c.id)
  const [waiting, used] = await Promise.all([
    db.select({ clientId: contentItems.clientId, kind: contentItems.kind, n: sql<number>`count(*)::int` }).from(contentItems)
      .where(and(inArray(contentItems.clientId, ids), gte(contentItems.period, now), inArray(contentItems.status, NOT_STARTED)))
      .groupBy(contentItems.clientId, contentItems.kind),
    db.select({ clientId: contentItems.clientId, keyword: contentItems.keyword }).from(contentItems).where(inArray(contentItems.clientId, ids)),
  ])
  return Promise.all(list.map(async (c) => {
    const kinds = typesFor(c, 'seo').filter((t) => t.kind !== 'gbp')
    const perMonth = kinds.reduce((a, t) => a + t.target, 0), has = new Set(kinds.map((t) => t.kind))
    const planned = waiting.filter((r) => r.clientId === c.id && has.has(r.kind)).reduce((a, r) => a + r.n, 0)
    const mine = new Set(used.filter((r) => r.clientId === c.id).map((r) => normKw(r.keyword)).filter(Boolean))
    const plan = await strategyToPlan(c.id)
    const strategy = plan.sections.length
      ? strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? now).filter((k) => k.kind && has.has(k.kind) && !mine.has(k.key)).length
      : 0
    const left = planned + strategy
    return { clientId: c.id, perMonth, planned, strategy, left, months: perMonth ? left / perMonth : null }
  }))
}

// "2.5 months", "3 months", "less than a month"
export const monthsText = (m: number) => (m < 1 ? 'less than a month' : `${Math.floor(m * 2) / 2} month${Math.floor(m * 2) / 2 === 1 ? '' : 's'}`)
