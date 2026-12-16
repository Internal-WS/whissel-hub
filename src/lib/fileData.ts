// A deliverable's attachments, for the team's page and (only the ones marked for the client) the portal.
import 'server-only'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentAttachments, files, users } from '@/db/schema'

export type Attachment = { id: string; name: string; type: string; size: number | null; clientVisible: boolean; at: Date; by: string | null }

export async function itemAttachments(itemId: string, forClient = false): Promise<Attachment[]> {
  const rows = await db.select({ id: contentAttachments.id, name: files.originalName, type: files.contentType, size: files.sizeBytes, clientVisible: contentAttachments.clientVisible,
    at: contentAttachments.createdAt, by: users.name, byEmail: users.email })
    .from(contentAttachments).innerJoin(files, eq(files.id, contentAttachments.fileId)).leftJoin(users, eq(users.id, contentAttachments.createdBy))
    .where(and(eq(contentAttachments.itemId, itemId), forClient ? eq(contentAttachments.clientVisible, true) : undefined)).orderBy(asc(contentAttachments.createdAt))
  return rows.map((r) => ({ id: r.id, name: r.name ?? 'file', type: r.type, size: r.size, clientVisible: r.clientVisible, at: r.at, by: forClient ? null : r.by || r.byEmail?.split('@')[0] || null }))
}
