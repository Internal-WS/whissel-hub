// Publishing finishes itself: each night, SEO deliverables at Scheduled whose publish date has come (Toronto) are marked
// Published, if they have their live URL (GBP posts need none). Logged in status_log with via 'nightly' and nobody as the
// person, so the History says the hub did it. Runs outside Next.js (part of the nightly pull), so no server-only imports.
import { and, eq, inArray, isNotNull, lte, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../db/schema'
import { SEO_KINDS } from '../lib/format'

const { contentItems, clients, statusLog } = schema

export async function publishDue(db: PostgresJsDatabase<typeof schema>, today: string, opts: { clientId?: string } = {}) {
  return db.transaction(async (tx) => {
    const due = await tx.select({ id: contentItems.id, status: contentItems.status, publishDate: contentItems.publishDate, publishedAt: contentItems.publishedAt, liveUrl: contentItems.liveUrl })
      .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
      .where(and(eq(clients.active, true), eq(contentItems.status, 'scheduled'), inArray(contentItems.kind, SEO_KINDS), isNotNull(contentItems.publishDate),
        lte(contentItems.publishDate, today), or(eq(contentItems.kind, 'gbp'), sql`length(coalesce(${contentItems.liveUrl}, '')) > 0`),
        opts.clientId ? eq(contentItems.clientId, opts.clientId) : undefined))
      .for('update', { of: contentItems })
    if (!due.length) return 0
    await tx.insert(statusLog).values(due.map((d) => ({
      itemId: d.id, fromStatus: d.status, toStatus: 'published', fromPublishedAt: d.publishedAt, fromPublishDate: d.publishDate, fromLiveUrl: d.liveUrl, byUser: null, via: 'nightly',
    })))
    // published on its date (noon Toronto, so the day shows right everywhere), unless it already had a time
    await tx.update(contentItems).set({ status: 'published', updatedAt: new Date(), publishedAt: sql`coalesce(${contentItems.publishedAt}, (${contentItems.publishDate}::timestamp + interval '12 hours') at time zone 'America/Toronto')` })
      .where(inArray(contentItems.id, due.map((d) => d.id)))
    return due.length
  })
}
