// Test clients: a client with `private_to` set is seen only by that person. Everyone else's lists, queues, dashboards,
// client pages and deliverable pages leave it out, and the connector does too (it passes the person's id itself).
import 'server-only'
import { cache } from 'react'
import { and, isNotNull, ne, notInArray, type AnyColumn } from 'drizzle-orm'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { getMe } from './perm'

// ids of the clients kept private to someone other than this person (nearly always none)
export async function hiddenIdsFor(meId: string | null): Promise<string[]> {
  const rows = await db.select({ id: clients.id }).from(clients)
    .where(meId ? and(isNotNull(clients.privateTo), ne(clients.privateTo, meId)) : isNotNull(clients.privateTo))
  return rows.map((r) => r.id)
}

// the same for whoever is signed in (the viewed person while "view as" is on), once per request
export const hiddenIds = cache(async () => hiddenIdsFor((await getMe())?.id ?? null))

// a where-condition that leaves the hidden clients out (undefined, so no filter, when there are none)
export const notHidden = (col: AnyColumn, ids: string[]) => (ids.length ? notInArray(col, ids) : undefined)

export const seesClient = (c: { privateTo: string | null }, meId: string | null | undefined) => !c.privateTo || c.privateTo === meId

// drop hidden clients (or rows with a clientId) from a list already loaded
export async function withoutHidden<T extends { id?: string; clientId?: string | null }>(rows: T[], key: 'id' | 'clientId' = 'clientId') {
  const ids = await hiddenIds()
  if (!ids.length) return rows
  const set = new Set(ids)
  return rows.filter((r) => !set.has(String(r[key] ?? '')))
}
