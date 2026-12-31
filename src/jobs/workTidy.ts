// The one-time tidy of deliverables for the cleaner flow (migration 0028 did the status renames; this is the part to
// preview first). Run with pnpm work:tidy [--write] (scripts/work-tidy.ts). Each change is logged in status_log with
// via 'tidy' and nobody as the person. SEO deliverables of active clients only:
//   live:     approved or scheduled pages with a live URL → Published (the live URL now marks it published)
//   gbp_due:  scheduled GBP posts whose publish date has passed → Published (the nightly job does this from now on)
//   optimized → Published (Optimized is no longer a step)
//   unwritten: at Writing with no article (GBP: no post copy) → Ready to write if it was approved for writing and has
//             what it needs (a blog's search intent), otherwise back to Planned
// Plain module: the script and the tests use it; no server-only imports.
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../db/schema'
import { SEO_KINDS } from '../lib/format'

const { contentItems, clients, statusLog } = schema
type Db = PostgresJsDatabase<typeof schema>

export type TidyRule = 'live' | 'gbp_due' | 'optimized' | 'unwritten'
export type TidyChange = { id: string; rule: TidyRule; from: string; to: string; client: string; name: string }

const empty = (col: typeof contentItems.content | typeof contentItems.body) => sql`length(trim(coalesce(${col}, ''))) = 0`

export async function planTidy(db: Db, today: string, opts: { clientIds?: string[] } = {}): Promise<TidyChange[]> {
  const scope: SQL[] = [eq(clients.active, true), inArray(contentItems.kind, SEO_KINDS), ...(opts.clientIds ? [inArray(contentItems.clientId, opts.clientIds)] : [])]
  const rows = await db.select({
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, liveUrl: contentItems.liveUrl, publishDate: contentItems.publishDate,
    approvedAt: contentItems.approvedAt, intent: contentItems.intent, keyword: contentItems.keyword, title: contentItems.title, slot: contentItems.slot,
    noText: sql<boolean>`case when ${contentItems.kind} = 'gbp' then ${empty(contentItems.body)} else ${empty(contentItems.content)} end`.mapWith(Boolean),
    client: clients.name,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(...scope, inArray(contentItems.status, ['approved', 'scheduled', 'optimized', 'drafting'])))
    .orderBy(clients.name, contentItems.period)
  const out: TidyChange[] = []
  for (const r of rows) {
    const name = r.kind === 'gbp' ? `GBP post #${r.slot ?? '?'}` : r.keyword || r.title || 'Untitled'
    const add = (rule: TidyRule, to: string) => out.push({ id: r.id, rule, from: r.status, to, client: r.client, name })
    if (r.status === 'optimized') add('optimized', 'published')
    else if (['approved', 'scheduled'].includes(r.status) && r.kind !== 'gbp' && r.liveUrl?.trim()) add('live', 'published')
    else if (r.status === 'scheduled' && r.kind === 'gbp' && r.publishDate && r.publishDate < today) add('gbp_due', 'published')
    else if (r.status === 'drafting' && r.noText) add('unwritten', r.approvedAt && !(r.kind === 'blog' && !r.intent) ? 'ready' : 'planned')
  }
  return out
}

export async function applyTidy(db: Db, changes: TidyChange[]) {
  let done = 0
  for (const c of changes) {
    await db.transaction(async (tx) => {
      const [it] = await tx.select().from(contentItems).where(eq(contentItems.id, c.id)).for('update')
      if (!it || it.status !== c.from) return // it moved since the preview
      await tx.insert(statusLog).values({ itemId: it.id, fromStatus: it.status, toStatus: c.to, fromPublishedAt: it.publishedAt, fromPublishDate: it.publishDate, fromLiveUrl: it.liveUrl, byUser: null, via: 'tidy' })
      await tx.update(contentItems).set({
        status: c.to,
        ...(c.to === 'published' && !it.publishedAt
          ? { publishedAt: it.publishDate ? sql`(${it.publishDate}::timestamp + interval '12 hours') at time zone 'America/Toronto'` : it.updatedAt }
          : {}),
        ...(c.to === 'planned' ? { approvedAt: null, approvedBy: null, aiForce: false } : {}),
        ...(c.rule === 'unwritten' && ['queued', 'failed', 'written'].includes(it.aiStatus ?? '') ? { aiStatus: null } : {}),
      }).where(eq(contentItems.id, it.id))
      done++
    })
  }
  return done
}
