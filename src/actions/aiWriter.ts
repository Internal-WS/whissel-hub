'use server'
// Sending planned keywords for writing (Ready to write, src/lib/workflow.ts toReady) from the Plan sheet,
// and taking them back. Approving needs Content calendar: Sign off; the article is saved as the person who approved
// it (by the Claude API writer, when AI_WRITER=on), so they also need Edit on that kind of deliverable. Blogs need their
// search intent first (chosen with the client when they were planned).
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, inArray, ne, or, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { requireAccess, requireAgency, itemRights } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { NOT_STARTED, cleanIntent, hasIntent, normKw, toPeriod } from '@/lib/seo'
import { changedFields, logEvents } from '@/lib/events'
import { WRITER_KINDS, writerProblems } from '@/lib/aiWriter'
import { backToPlan, toReady } from '@/lib/workflow'
import { writerOn } from '@/lib/writerEnv'

// added to the message when the writer can't run yet
const waitNote = async () => { if (!writerOn()) return ' They’re on Content writing now, and in the writing queue for Claude.'; const m = await writerProblems(); return m.length ? ` The Claude API writer isn’t running on this server yet, so they wait in the queue (still needed: ${m.join(', ')}).` : '' }

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const isId = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success
const back = (slug: string, m: string | null) => `/seo/clients/${encodeURIComponent(slug)}/plan${m ? `?m=${m.slice(0, 7)}` : ''}`
// the Plan sheet (src/views/PlanSheet.tsx) sends its own address back, so people stay on it
const safeBack = (fallback: string, from: unknown) => (typeof from === 'string' && /^\/seo\/(plan|automations|work|clients\/[\w-]+\/[\w-]+)(\?[\w=&%.+-]*)?$/.test(from) ? from : fallback)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// the planned keywords that can go to Ready to write (no article yet, Edit on them, a blog's intent chosen), moved there
async function sendRows(me: Awaited<ReturnType<typeof requireAccess>>, rows: (typeof contentItems.$inferSelect)[]) {
  const open = rows.filter((r) => !(r.content ?? '').trim() && (r.keyword || r.title))
  const noRights = open.filter((r) => !itemRights(me, r.kind, r.status).edit)
  const noIntent = open.filter((r) => itemRights(me, r.kind, r.status).edit && hasIntent(r.kind) && !r.intent)
  // the move is in status_log (History: "Moved to Ready to write")
  const moved = await toReady(me, open.filter((r) => !noRights.includes(r) && !noIntent.includes(r)).map((r) => r.id))
  return { ok: moved, noRights, noIntent }
}

// take a Ready to write keyword back to planning before anyone writes it
export async function cancelWriting(clientId: string, slug: string, month: string, itemId: string, from: string) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack(back(slug, toPeriod(month)), from)
  if (!isId(itemId) || !isId(clientId)) go(to, 'err', 'That keyword no longer exists.')
  const [it] = await db.select({ kind: contentItems.kind, status: contentItems.status }).from(contentItems).where(and(eq(contentItems.id, itemId), eq(contentItems.clientId, clientId)))
  if (!it || !itemRights(me, it.kind, it.status).edit) go(to, 'err', 'Taking it back needs Edit on that kind of deliverable.')
  if (!(await backToPlan(me, [itemId], 'plan')).length) go(to, 'err', 'Someone has already started writing it (or it was taken back).')
  go(to, 'ok', 'Taken back to planning.')
}

// try a failed one again; "Write anyway" on one Claude flagged tells it the team checked the overlap
export async function retryWriting(clientId: string, slug: string, month: string, itemId: string, force: boolean, from: string) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack(back(slug, toPeriod(month)), from)
  if (!isId(itemId) || !isId(clientId)) go(to, 'err', 'That keyword no longer exists.')
  const [it] = await db.select().from(contentItems).where(and(eq(contentItems.id, itemId), eq(contentItems.clientId, clientId)))
  if (!it || !NOT_STARTED.includes(it.status) || (it.content ?? '').trim() || !['failed', 'flagged'].includes(it.aiStatus ?? '')) go(to, 'err', 'It can’t be sent for writing again now: it’s been written or moved on.')
  if (!itemRights(me, it!.kind, it!.status).edit) go(to, 'err', 'Approving it needs Edit on that kind of deliverable too, because the article is saved as you.')
  if (hasIntent(it!.kind) && !it!.intent) go(to, 'err', 'Set the blog’s search intent first.')
  if (it!.status === 'ready') {
    // couldn't be written by the API writer: it's still Ready to write, so it just goes back in the queue
    await db.update(contentItems).set({ approvedAt: new Date(), approvedBy: me.id, aiStatus: null }).where(and(eq(contentItems.id, itemId), eq(contentItems.aiStatus, 'failed')))
  } else if (!(await toReady(me, [itemId], { force })).length) go(to, 'err', 'It can’t be sent for writing again now.')
  await logEvents(db, [{ itemId, type: 'ai_approved', byUser: me.id, note: force ? 'Write anyway' : 'Retry' }])
  go(to, 'ok', force ? 'Ready to write again: it’ll be written anyway, with an angle that doesn’t compete.' : 'Ready to write again.')
}

// the Plan sheet (src/views/PlanSheet.tsx): the ticked keywords of one client, from any month
export async function approveIds(clientId: string, from: string, fd: FormData) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack('/seo', from)
  const ids = fd.getAll('ids').filter(isId)
  if (!isId(clientId) || !ids.length) go(to, 'err', 'Tick the keywords to send first.')
  const rows = await db.select().from(contentItems).where(and(
    eq(contentItems.clientId, clientId), inArray(contentItems.id, ids), eq(contentItems.status, 'planned'),
    or(isNull(contentItems.aiStatus), ne(contentItems.aiStatus, 'flagged')),
  ))
  const { ok, noRights, noIntent } = await sendRows(me, rows)
  const left = [
    noIntent.length && `${plural(noIntent.length, 'blog')} need${noIntent.length === 1 ? 's' : ''} a search intent first`,
    noRights.length && `${plural(noRights.length, 'keyword')} need${noRights.length === 1 ? 's' : ''} Edit on that kind of deliverable, because the article is saved as you`,
  ].filter(Boolean).join('; ')
  if (!ok.length) go(to, 'err', left || 'Nothing to send: those keywords are already Ready to write, written or moved on.')
  go(to, 'ok', `${plural(ok.length, 'keyword')} Ready to write.${left ? ` Not sent: ${left}.` : ''}${await waitNote()}`)
}

// the Plan sheet: a blog's search intent, from the dropdown on its row (Edit on blogs). Not while Claude is
// writing it or once it's written. Returns the result instead of redirecting, so the page doesn't reload; revalidating
// refreshes the row (it can be ticked once it has an intent).
export async function saveIntent(itemId: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireAgency()
  if (!isId(itemId)) return { ok: false, error: 'That keyword no longer exists.' }
  const [it] = await db.select().from(contentItems).where(eq(contentItems.id, itemId))
  if (!it || !hasIntent(it.kind)) return { ok: false, error: 'Only blogs have a search intent.' }
  if (!itemRights(me, it.kind, it.status).edit) return { ok: false, error: 'Needs Edit on blogs.' }
  if (!NOT_STARTED.includes(it.status) || (it.content ?? '').trim() || it.aiStatus === 'writing') return { ok: false, error: 'It’s being written or it’s been written.' }
  const f = { intent: cleanIntent(String(value ?? '')) }, fields = changedFields(it.kind, it, f)
  if (!fields.length) return { ok: true }
  await db.update(contentItems).set({ ...f, updatedAt: new Date() }).where(eq(contentItems.id, itemId))
  await logEvents(db, [{ itemId, type: 'edited', byUser: me.id, fields }])
  revalidatePath('/seo', 'layout')
  return { ok: true }
}

// the Plan sheet: a keyword typed straight into its row (Edit on that kind of deliverable). Only while
// nobody has started writing it: no article yet, and not being written or written by Claude. Returns the result instead
// of redirecting, so the page doesn't reload. A keyword the client already has is refused, like when planning.
export async function saveKeyword(itemId: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireAgency()
  if (!isId(itemId)) return { ok: false, error: 'That keyword no longer exists.' }
  const [it] = await db.select().from(contentItems).where(eq(contentItems.id, itemId))
  if (!it || !WRITER_KINDS.includes(it.kind)) return { ok: false, error: 'That keyword no longer exists.' }
  if (!itemRights(me, it.kind, it.status).edit) return { ok: false, error: 'Needs Edit on that kind of deliverable.' }
  if (!NOT_STARTED.includes(it.status) || (it.content ?? '').trim() || it.aiStatus === 'writing') return { ok: false, error: 'It’s already being written, so the keyword can’t change here.' }
  const keyword = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!keyword) return { ok: false, error: 'Type a keyword.' }
  if (normKw(keyword) === normKw(it.keyword)) return { ok: true }
  const same = await db.select({ k: contentItems.keyword }).from(contentItems).where(and(eq(contentItems.clientId, it.clientId), inArray(contentItems.kind, WRITER_KINDS)))
  if (same.some((r) => normKw(r.k) === normKw(keyword))) return { ok: false, error: 'This client already has that keyword.' }
  const f = { keyword }, fields = changedFields(it.kind, it, f)
  await db.update(contentItems).set({ ...f, updatedAt: new Date() }).where(eq(contentItems.id, itemId))
  await logEvents(db, [{ itemId, type: 'edited', byUser: me.id, fields }])
  revalidatePath('/seo', 'layout')
  return { ok: true }
}

