// When a client approves their strategy, its content calendar goes into the plan. Each calendar keyword of the client's
// types (not GBP posts) that the client doesn't have yet is added as Planned in its calendar month (this month, if that
// has passed), with the strategy's type, working title, URL slug and blog intent, and a publish date spread over the
// month's weekdays, away from days that type already uses. Pages the strategy marks live go on the Content refresh
// workflow. The team still sends each one to Ready to write, as with any planned keyword: approval only adds and dates.
// Plain module (no server-only): the approval (src/lib/docflow.ts) and `pnpm strategy:plan` (strategies approved before
// this existed) both use it. Callers run it in a transaction. Logged in item_events as added, with nobody as the person.
import { and, desc, eq, gte, inArray, isNotNull } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../db/schema'
import { cleanIntent, normKw, spreadDays, thisMonth, toPeriod, typesFor } from './seo'
import { strategyKeywords } from './strategyKeywords'
import { flowChoices, loadFlows } from './flow'
import { logEvents } from './events'

const { clients, contentItems, strategyRounds } = schema
type Db = Pick<PostgresJsDatabase<typeof schema>, 'select' | 'insert'>

export type PlannedRow = { keyword: string; kind: string; period: string; publishDate: string; title: string | null; refresh: boolean }
export const STRATEGY_NOTE = 'Strategy approved' // item_events.note: "Strategy approved, version N"

// what the client's last approved strategy adds to the plan (write: false only works it out)
export async function planFromStrategy(db: Db, clientId: string, { write }: { write: boolean }) {
  const none = { round: null as number | null, rows: [] as PlannedRow[] }
  const [c] = await db.select().from(clients).where(eq(clients.id, clientId))
  if (!c?.active) return none
  const [r] = await db.select().from(strategyRounds).where(and(eq(strategyRounds.clientId, clientId), eq(strategyRounds.status, 'approved'))).orderBy(desc(strategyRounds.round)).limit(1)
  if (!r) return none
  const now = thisMonth()
  const kinds = new Set(typesFor(c, 'seo').map((t) => t.kind).filter((k) => k !== 'gbp'))
  const topics = strategyKeywords(r.sections.map((x) => ({ title: x.title, body: x.body })), toPeriod((r.lockedAt ?? r.createdAt).toISOString()) ?? now)
    .filter((k) => k.month && k.kind && kinds.has(k.kind))
  const used = new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, clientId))).map((x) => normKw(x.k)).filter(Boolean))
  const fresh = topics.filter((k) => !used.has(k.key) && !!used.add(k.key))
  if (!fresh.length) return { round: r.round, rows: [] }

  // per type and month, the days that type already has are kept free while the month has room
  const dated = await db.select({ kind: contentItems.kind, day: contentItems.publishDate }).from(contentItems)
    .where(and(eq(contentItems.clientId, clientId), isNotNull(contentItems.publishDate), gte(contentItems.publishDate, now), inArray(contentItems.kind, [...kinds])))
  const groups = new Map<string, typeof fresh>()
  for (const k of fresh) { const key = `${k.kind}|${k.month! > now ? k.month : now}`; groups.set(key, [...(groups.get(key) ?? []), k]) }
  const picks: { row: PlannedRow; k: (typeof fresh)[number] }[] = []
  for (const [key, list] of groups) {
    const [kind, period] = key.split('|')
    const days = spreadDays(period, list.length, new Set(dated.filter((d) => d.kind === kind && d.day!.startsWith(period.slice(0, 7))).map((d) => d.day!)))
    list.forEach((k, n) => picks.push({ k, row: { keyword: k.keyword, kind, period, publishDate: days[n], title: k.title, refresh: !!k.live } }))
  }
  picks.sort((a, b) => a.row.publishDate.localeCompare(b.row.publishDate) || a.row.kind.localeCompare(b.row.kind))
  const out = { round: r.round, rows: picks.map((p) => p.row) }
  if (!write) return out

  const flows = await loadFlows(db)
  const added = await db.insert(contentItems).values(picks.map(({ k, row: { kind, period, publishDate } }) => {
    const refresh = k.live ? flowChoices(flows, kind).find((f) => f.key === 'refresh') : undefined
    return {
      clientId, kind, period, publishDate, keyword: k.keyword, title: k.title,
      urlSlug: k.path?.split('/').filter(Boolean).at(-1)?.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 200) || null,
      intent: kind === 'blog' ? cleanIntent(k.intent ?? '') : null,
      ...(refresh ? { workflowId: refresh.id, workflowVersion: refresh.version } : {}),
    }
  })).returning({ id: contentItems.id })
  await logEvents(db, added.map((a) => ({ itemId: a.id, type: 'created', byUser: null, note: `${STRATEGY_NOTE}, version ${r.round}` })))
  return out
}
