// Queries for the SEO Hub. Callers check permissions first (lib/perm).
import 'server-only'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { notFound } from 'next/navigation'
import { db } from '@/db'
import { clients, contentItems, pipelineDeals, users } from '@/db/schema'
import { HUB_KINDS, typesFor, type Hub } from './seo'
import { getMe } from './perm'
import { hiddenIds, notHidden, seesClient } from './hidden'

// the columns lists and calendars need (not the article text)
export const ITEM_COLS = {
  id: contentItems.id, clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status, period: contentItems.period, slot: contentItems.slot,
  keyword: contentItems.keyword, title: contentItems.title, body: contentItems.body, liveUrl: contentItems.liveUrl, linkedUrl: contentItems.linkedUrl,
  indexStatus: contentItems.indexStatus, publishDate: contentItems.publishDate, publishedAt: contentItems.publishedAt, updatedAt: contentItems.updatedAt,
  workflowId: contentItems.workflowId, workflowVersion: contentItems.workflowVersion,
}

// active clients of a hub (those with its deliverable types), leaving out clients still onboarding
export async function seoClients({ includeOnboarding = false, hub = 'seo' as Hub } = {}) {
  const [list, onboarding] = await Promise.all([
    db.select().from(clients).where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()))).orderBy(clients.name),
    db.select({ id: pipelineDeals.clientId }).from(pipelineDeals).where(and(eq(pipelineDeals.stage, 'onboarding'), isNotNull(pipelineDeals.clientId))),
  ])
  const ob = new Set(onboarding.map((o) => o.id))
  const seo = list.filter((c) => typesFor(c, hub).length)
  return { clients: includeOnboarding ? seo : seo.filter((c) => !ob.has(c.id)), hidden: seo.filter((c) => ob.has(c.id)).length }
}

export async function seoClient(slug: string) {
  const c = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!c || !seesClient(c, (await getMe())?.id)) notFound()
  return c
}

export async function clientItems(clientId: string, hub: Hub = 'seo') {
  return db.select(ITEM_COLS).from(contentItems).where(and(eq(contentItems.clientId, clientId), inArray(contentItems.kind, HUB_KINDS[hub])))
}

export type ItemRow = Awaited<ReturnType<typeof clientItems>>[number]

export async function team() {
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(isNotNull(users.agencyRole))
  return rows.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
}

// items waiting in the given statuses, with their client, oldest first
export async function queue(statuses: string[], hub: Hub = 'seo') {
  return db.select({ ...ITEM_COLS, clientName: clients.name, clientSlug: clients.slug, logoUrl: clients.logoUrl, website: clients.website, contentTypes: clients.contentTypes })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(inArray(contentItems.status, statuses), inArray(contentItems.kind, HUB_KINDS[hub]), notHidden(contentItems.clientId, await hiddenIds())))
    .orderBy(clients.name, contentItems.period, sql`${contentItems.publishDate} nulls last`, contentItems.slot, contentItems.updatedAt)
}
export type QueueRow = Awaited<ReturnType<typeof queue>>[number]
