// Serves a deliverable's saved images (src/lib/media.ts). The team sees those of deliverables they can open (page access);
// a client only sees
// images of their own deliverables once those are visible in the portal (VISIBLE in src/lib/portal.ts).
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { getMe, itemRights } from '@/lib/perm'
import { VISIBLE } from '@/lib/portal'
import { IMAGE_TYPES, imageKey, isImageFile, isItemId } from '@/lib/media'
import { serveStored } from '@/lib/serveFile'

export async function GET(_req: Request, { params }: { params: Promise<{ item: string; file: string }> }) {
  const { item, file } = await params
  const none = new Response('Not found', { status: 404 })
  if (!isItemId(item) || !isImageFile(file)) return none
  const me = await getMe()
  if (!me) return new Response('Sign in first', { status: 401 })
  const it = await db.query.contentItems.findFirst({ where: eq(contentItems.id, item), columns: { clientId: true, status: true, kind: true } })
  if (!it) return none
  if (me.agencyRole ? !itemRights(me, it.kind, it.status).open : !VISIBLE.includes(it.status) || !me.memberships.some((m) => m.clientId === it.clientId)) return none
  return serveStored(imageKey(item, file), { contentType: IMAGE_TYPES[file.split('.').pop()!], cache: 'private, max-age=86400', inline: true })
}
