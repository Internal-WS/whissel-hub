'use server'
// The Content writing page (src/app/seo/writing): setting a keyword's search intent for the writer's prompt.
// Needs Content writing: Edit, and only while the deliverable is still with the writer.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { requireAccess } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { SEO_KINDS } from '@/lib/format'
import { z } from 'zod'
import { SUBMIT_FROM, cleanIntent } from '@/lib/seo'
import { changedFields, logEvent } from '@/lib/events'

const isId = (v: string) => z.uuid().safeParse(v).success

export async function setIntent(id: string, back: string, fd: FormData) {
  const me = await requireAccess('writing', 'edit')
  const to = back.startsWith('/seo/writing') ? back : '/seo/writing'
  const it = isId(id) ? await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) }) : undefined
  if (!it || !SEO_KINDS.includes(it.kind) || it.kind === 'gbp') redirect(withFlash(to, 'err', 'That deliverable no longer exists.'))
  const intent = cleanIntent(String(fd.get('intent') ?? ''))
  const fields = changedFields(it.kind, it, { intent })
  if (fields.length) {
    const [ok] = await db.update(contentItems).set({ intent, updatedAt: new Date() })
      .where(and(eq(contentItems.id, it.id), inArray(contentItems.status, SUBMIT_FROM))).returning({ id: contentItems.id })
    if (!ok) redirect(withFlash(to, 'err', 'It has moved on from the writer, so the intent can only be changed on the deliverable.'))
    await logEvent(db, { itemId: it.id, type: 'edited', byUser: me.id, fields })
  }
  revalidatePath('/seo/writing')
  redirect(withFlash(to, 'ok', fields.length ? 'Intent saved' : 'No change'))
}
