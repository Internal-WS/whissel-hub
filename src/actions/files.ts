'use server'
// Attachments on deliverables (a PDF, a spreadsheet, a design). Only the team adds, shows to the client, or removes them.
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contentAttachments, contentItems, files } from '@/db/schema'
import { requireAgency, itemRights, type Me } from '@/lib/perm'
import { ATTACHMENT_TYPES, INLINE_TYPES, MAX_ATTACHMENT, extOf, putFile, safeName } from '@/lib/files'
import { sniff } from '@/lib/library'
import { storage } from '@/lib/storage'
import { logEvent } from '@/lib/events'

const fail = (why: string) => ({ ok: false as const, why })
const isUuid = (v: string) => z.uuid().safeParse(v).success
// attachments are changed by whoever may edit the deliverable (page access)
async function mayChange(me: Me, attachmentId: string) {
  const [row] = await db.select({ kind: contentItems.kind, status: contentItems.status }).from(contentAttachments).innerJoin(contentItems, eq(contentItems.id, contentAttachments.itemId)).where(eq(contentAttachments.id, attachmentId))
  return row ? itemRights(me, row.kind, row.status).edit : null
}
const SNIFF: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/webp': 'webp' }

// one file per call, so the page can show progress and a big batch doesn't hit the size limit
export async function uploadAttachment(itemId: string, fd: FormData) {
  try {
    const me = await requireAgency()
    if (!isUuid(itemId)) return fail('bad deliverable')
    const item = await db.query.contentItems.findFirst({ where: eq(contentItems.id, itemId), columns: { id: true, clientId: true, kind: true, status: true } })
    if (!item) return fail('that deliverable was deleted')
    if (!itemRights(me, item.kind, item.status).edit) return fail('you can’t change this deliverable')
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return fail('no file')
    if (file.size > MAX_ATTACHMENT) return fail('over 25 MB')
    const name = safeName(file.name || 'file'), ext = extOf(name), type = ATTACHMENT_TYPES[ext]
    if (!type) return fail('that kind of file can’t be attached')
    const body = Buffer.from(await file.arrayBuffer())
    // an image shown in the page must really be that kind of image
    if (INLINE_TYPES.has(type) && sniff(body) !== SNIFF[type]) return fail(`doesn’t look like a .${ext} image`)
    const fileId = await putFile(db, { key: `files/${item.clientId}/${randomUUID()}.${ext}`, body, contentType: type, purpose: 'attachment', clientId: item.clientId, uploadedBy: me.id, originalName: name })
    await db.insert(contentAttachments).values({ itemId, fileId, clientVisible: fd.get('clientVisible') === 'on', createdBy: me.id })
    await logEvent(db, { itemId, type: 'file_added', byUser: me.id, note: name })
    return { ok: true as const }
  } catch (e) {
    return fail(e instanceof Error && /Body exceeded/i.test(e.message) ? 'over 25 MB' : 'couldn’t be saved')
  }
}

// the client sees an attachment only when this is on and the deliverable has passed internal QA
export async function setAttachmentVisible(id: string, visible: boolean) {
  const me = await requireAgency()
  if (!isUuid(id)) return fail('bad attachment')
  const ok = await mayChange(me, id)
  if (!ok) return fail(ok === null ? 'that file was removed' : 'you can’t change this deliverable')
  await db.update(contentAttachments).set({ clientVisible: visible }).where(eq(contentAttachments.id, id))
  return { ok: true as const }
}

export async function deleteAttachment(id: string) {
  const me = await requireAgency()
  if (!isUuid(id)) return fail('bad attachment')
  const ok = await mayChange(me, id)
  if (ok === null) return { ok: true as const }
  if (!ok) return fail('you can’t change this deliverable')
  const [row] = await db.select({ fileId: files.id, key: files.storageKey, itemId: contentAttachments.itemId, name: files.originalName }).from(contentAttachments).innerJoin(files, eq(files.id, contentAttachments.fileId)).where(eq(contentAttachments.id, id))
  if (!row) return { ok: true as const }
  await db.delete(files).where(eq(files.id, row.fileId)) // removes the attachment row too
  await logEvent(db, { itemId: row.itemId, type: 'file_removed', byUser: me.id, note: row.name })
  await storage().remove(row.key).catch(() => {}) // a file left behind is harmless; the record is gone
  return { ok: true as const }
}
