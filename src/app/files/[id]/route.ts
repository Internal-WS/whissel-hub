// Serves a deliverable's attachment (src/actions/files.ts). The team sees those on deliverables they can open (page
// access); a client login only ones the team
// marked "client can see", on its own client's deliverables, once those have passed internal QA (VISIBLE).
// Images open in the browser (add ?download to save instead); everything else downloads.
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contentAttachments, contentItems, files } from '@/db/schema'
import { getMe, itemRights } from '@/lib/perm'
import { VISIBLE } from '@/lib/portal'
import { INLINE_TYPES } from '@/lib/files'
import { serveStored } from '@/lib/serveFile'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const none = new Response('Not found', { status: 404 })
  if (!z.uuid().safeParse(id).success) return none
  const me = await getMe()
  if (!me) return new Response('Sign in first', { status: 401 })
  const [a] = await db.select({ key: files.storageKey, type: files.contentType, name: files.originalName, visible: contentAttachments.clientVisible, clientId: contentItems.clientId, status: contentItems.status, kind: contentItems.kind })
    .from(contentAttachments).innerJoin(files, eq(files.id, contentAttachments.fileId)).innerJoin(contentItems, eq(contentItems.id, contentAttachments.itemId))
    .where(eq(contentAttachments.id, id))
  if (!a) return none
  // the team: whoever can open the deliverable (page access); a client: marked visible, past internal QA, their own client
  if (me.agencyRole ? !itemRights(me, a.kind, a.status).open : !(a.visible && VISIBLE.includes(a.status) && me.memberships.some((m) => m.clientId === a.clientId))) return none
  const inline = INLINE_TYPES.has(a.type) && !new URL(req.url).searchParams.has('download')
  return serveStored(a.key, { contentType: a.type, cache: 'private, max-age=3600', inline, downloadName: a.name ?? 'file' })
}
