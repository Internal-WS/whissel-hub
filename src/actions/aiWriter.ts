'use server'
// Approving planned keywords for the Claude API writer (src/lib/aiWriter.ts), on a client's Plan tab. Approving needs
// Content calendar: Sign off; the article is then saved as the person who approved it, so they also need Edit on that
// kind of deliverable. Blogs need their search intent first (chosen with the client when they were planned).
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, inArray, or, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { clients, contentItems } from '@/db/schema'
import { requireAccess, requireAgency, itemRights } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { PLAN_OPEN, cleanIntent, hasIntent, normKw, toPeriod } from '@/lib/seo'
import { changedFields, logEvents } from '@/lib/events'
import { APP, WRITER_FROM, WRITER_KINDS, writerProblems } from '@/lib/aiWriter'
import { writerOn } from '@/lib/writerEnv'

// added to the message when the writer can't run yet
const waitNote = async () => { if (!writerOn()) return ' They’re on Content writing now, and in the writing queue for Claude.'; const m = await writerProblems(); return m.length ? ` The Claude API writer isn’t running on this server yet, so they wait in the queue (still needed: ${m.join(', ')}).` : '' }

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const isId = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success
const back = (slug: string, m: string | null) => `/seo/clients/${encodeURIComponent(slug)}/plan${m ? `?m=${m.slice(0, 7)}` : ''}`
// the Plan page in the header (src/views/PlanOverview.tsx) sends its own address back, so people stay on it
const safeBack = (fallback: string, from: unknown) => (typeof from === 'string' && /^\/seo\/plan(\?[\w=&%.-]*)?$/.test(from) ? from : fallback)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// the ticked keywords, or every keyword of the month waiting for approval ("Approve all")
export async function approveForWriting(clientId: string, slug: string, month: string, fd: FormData) {
  const me = await requireAccess('calendar', 'signoff')
  const m = toPeriod(month), to = back(slug, m)
  if (!isId(clientId) || !m) go(to, 'err', 'That month isn’t right.')
  const all = fd.get('all') === '1', ids = fd.getAll('ids').filter(isId)
  if (!all && !ids.length) go(to, 'err', 'Tick the keywords to approve first.')
  const rows = await db.select().from(contentItems).where(and(
    eq(contentItems.clientId, clientId), eq(contentItems.period, m!), inArray(contentItems.kind, WRITER_KINDS), inArray(contentItems.status, WRITER_FROM),
    or(isNull(contentItems.aiStatus), inArray(contentItems.aiStatus, ['failed', 'flagged'])), ...(all ? [] : [inArray(contentItems.id, ids)]),
  ))
  const open = rows.filter((r) => !(r.content ?? '').trim() && (r.keyword || r.title))
  const noRights = open.filter((r) => !itemRights(me, r.kind, r.status).edit)
  const noIntent = open.filter((r) => itemRights(me, r.kind, r.status).edit && hasIntent(r.kind) && !r.intent)
  const ok = open.filter((r) => !noRights.includes(r) && !noIntent.includes(r))
  if (ok.length) {
    await db.update(contentItems).set({ approvedAt: new Date(), approvedBy: me.id, aiStatus: 'queued', aiNote: null, aiForce: false })
      .where(inArray(contentItems.id, ok.map((r) => r.id)))
    await logEvents(db, ok.map((r) => ({ itemId: r.id, type: 'ai_approved', byUser: me.id })))
  }
  const left = [
    noIntent.length && `${plural(noIntent.length, 'blog')} need${noIntent.length === 1 ? 's' : ''} a search intent first`,
    noRights.length && `${plural(noRights.length, 'keyword')} need${noRights.length === 1 ? 's' : ''} Edit on that kind of deliverable, because the article is saved as you`,
  ].filter(Boolean).join('; ')
  if (!ok.length) go(to, 'err', left || 'Nothing to approve: those keywords are already queued, written or moved on.')
  go(to, 'ok', `${plural(ok.length, 'keyword')} sent for writing${writerOn() ? `: Claude writes ${ok.length === 1 ? 'it' : 'them'} one at a time and sends ${ok.length === 1 ? 'it' : 'each'} to QA1` : ''}.${left ? ` Not sent: ${left}.` : ''}${await waitNote()}`)
}

// take a queued keyword back before Claude starts on it
export async function cancelWriting(clientId: string, slug: string, month: string, itemId: string, from: string) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack(back(slug, toPeriod(month)), from)
  if (!isId(itemId) || !isId(clientId)) go(to, 'err', 'That keyword no longer exists.')
  const [r] = await db.update(contentItems).set({ aiStatus: null, aiNote: null, approvedAt: null, approvedBy: null, aiForce: false })
    .where(and(eq(contentItems.id, itemId), eq(contentItems.clientId, clientId), eq(contentItems.aiStatus, 'queued'))).returning({ id: contentItems.id })
  if (!r) go(to, 'err', 'Claude has already started on it (or it was taken back).')
  await logEvents(db, [{ itemId, type: 'note', byUser: me.id, note: `Taken back from the ${APP} writer before it started.` }])
  go(to, 'ok', 'Taken back to review.')
}

// try a failed one again; "Write anyway" on one Claude flagged tells it the team checked the overlap
export async function retryWriting(clientId: string, slug: string, month: string, itemId: string, force: boolean, from: string) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack(back(slug, toPeriod(month)), from)
  if (!isId(itemId) || !isId(clientId)) go(to, 'err', 'That keyword no longer exists.')
  const [it] = await db.select().from(contentItems).where(and(eq(contentItems.id, itemId), eq(contentItems.clientId, clientId)))
  if (!it || !WRITER_FROM.includes(it.status) || (it.content ?? '').trim() || !['failed', 'flagged'].includes(it.aiStatus ?? '')) go(to, 'err', 'It can’t be sent back to Claude now: it’s been written or moved on.')
  if (!itemRights(me, it!.kind, it!.status).edit) go(to, 'err', 'Approving it needs Edit on that kind of deliverable too, because the article is saved as you.')
  if (hasIntent(it!.kind) && !it!.intent) go(to, 'err', 'Set the blog’s search intent first.')
  await db.update(contentItems).set({ approvedAt: new Date(), approvedBy: me.id, aiStatus: 'queued', aiForce: force && it!.aiStatus === 'flagged' })
    .where(and(eq(contentItems.id, itemId), inArray(contentItems.aiStatus, ['failed', 'flagged'])))
  await logEvents(db, [{ itemId, type: 'ai_approved', byUser: me.id, note: force ? 'Write anyway' : 'Retry' }])
  go(to, 'ok', force ? 'Sent back to Claude to write anyway, with an angle that doesn’t compete.' : 'Back in the queue.')
}

// the Plan page in the header: the ticked keywords of any clients, every one waiting in the view ("all" = 1), or every
// one waiting for one client (its box's button, "all" = the client's id)
export async function approveAcross(month: string, from: string, fd: FormData) {
  const me = await requireAccess('calendar', 'signoff')
  const m = toPeriod(month), to = safeBack('/seo/plan', from)
  if (!m) go(to, 'err', 'That month isn’t right.')
  const all = fd.get('all'), oneClient = isId(all) ? all : null
  const ids = (all ? fd.getAll('waiting') : fd.getAll('ids')).filter(isId)
  if (!ids.length) go(to, 'err', 'Tick the keywords to send to Claude first.')
  const rows = await db.select().from(contentItems).where(and(
    eq(contentItems.period, m!), inArray(contentItems.id, ids), ...(oneClient ? [eq(contentItems.clientId, oneClient)] : []), inArray(contentItems.kind, WRITER_KINDS), inArray(contentItems.status, WRITER_FROM),
    or(isNull(contentItems.aiStatus), inArray(contentItems.aiStatus, ['failed', 'flagged'])),
  ))
  const open = rows.filter((r) => !(r.content ?? '').trim() && (r.keyword || r.title))
  const noRights = open.filter((r) => !itemRights(me, r.kind, r.status).edit)
  const noIntent = open.filter((r) => itemRights(me, r.kind, r.status).edit && hasIntent(r.kind) && !r.intent)
  const ok = open.filter((r) => !noRights.includes(r) && !noIntent.includes(r))
  if (ok.length) {
    await db.update(contentItems).set({ approvedAt: new Date(), approvedBy: me.id, aiStatus: 'queued', aiNote: null, aiForce: false })
      .where(inArray(contentItems.id, ok.map((r) => r.id)))
    await logEvents(db, ok.map((r) => ({ itemId: r.id, type: 'ai_approved', byUser: me.id })))
  }
  const left = [
    noIntent.length && `${plural(noIntent.length, 'blog')} need${noIntent.length === 1 ? 's' : ''} a search intent first`,
    noRights.length && `${plural(noRights.length, 'keyword')} need${noRights.length === 1 ? 's' : ''} Edit on that kind of deliverable, because the article is saved as you`,
  ].filter(Boolean).join('; ')
  if (!ok.length) go(to, 'err', left || 'Nothing to send: those keywords are already with Claude, written or moved on.')
  go(to, 'ok', `${plural(ok.length, 'keyword')} sent for writing${writerOn() ? ': Claude writes them one at a time and sends each to QA1' : ''}.${left ? ` Not sent: ${left}.` : ''}${await waitNote()}`)
}

// the Plan page in the header: a blog's search intent, from the dropdown on its row (Edit on blogs). Not while Claude is
// writing it or once it's written. Returns the result instead of redirecting, so the page doesn't reload; revalidating
// refreshes the row (it can be ticked once it has an intent).
export async function saveIntent(itemId: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireAgency()
  if (!isId(itemId)) return { ok: false, error: 'That keyword no longer exists.' }
  const [it] = await db.select().from(contentItems).where(eq(contentItems.id, itemId))
  if (!it || !hasIntent(it.kind)) return { ok: false, error: 'Only blogs have a search intent.' }
  if (!itemRights(me, it.kind, it.status).edit) return { ok: false, error: 'Needs Edit on blogs.' }
  if (!PLAN_OPEN.includes(it.status) || ['writing', 'written'].includes(it.aiStatus ?? '')) return { ok: false, error: 'Claude is writing it or it’s been written.' }
  const f = { intent: cleanIntent(String(value ?? '')) }, fields = changedFields(it.kind, it, f)
  if (!fields.length) return { ok: true }
  await db.update(contentItems).set({ ...f, updatedAt: new Date() }).where(eq(contentItems.id, itemId))
  await logEvents(db, [{ itemId, type: 'edited', byUser: me.id, fields }])
  revalidatePath('/seo/plan')
  return { ok: true }
}

// the Plan page in the header: a keyword typed straight into its row (Edit on that kind of deliverable). Only while
// nobody has started writing it: no article yet, and not being written or written by Claude. Returns the result instead
// of redirecting, so the page doesn't reload. A keyword the client already has is refused, like when planning.
export async function saveKeyword(itemId: string, value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireAgency()
  if (!isId(itemId)) return { ok: false, error: 'That keyword no longer exists.' }
  const [it] = await db.select().from(contentItems).where(eq(contentItems.id, itemId))
  if (!it || !WRITER_KINDS.includes(it.kind)) return { ok: false, error: 'That keyword no longer exists.' }
  if (!itemRights(me, it.kind, it.status).edit) return { ok: false, error: 'Needs Edit on that kind of deliverable.' }
  if (!PLAN_OPEN.includes(it.status) || (it.content ?? '').trim() || ['writing', 'written'].includes(it.aiStatus ?? '')) return { ok: false, error: 'It’s already being written, so the keyword can’t change here.' }
  const keyword = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!keyword) return { ok: false, error: 'Type a keyword.' }
  if (normKw(keyword) === normKw(it.keyword)) return { ok: true }
  const same = await db.select({ k: contentItems.keyword }).from(contentItems).where(and(eq(contentItems.clientId, it.clientId), inArray(contentItems.kind, WRITER_KINDS)))
  if (same.some((r) => normKw(r.k) === normKw(keyword))) return { ok: false, error: 'This client already has that keyword.' }
  const f = { keyword }, fields = changedFields(it.kind, it, f)
  await db.update(contentItems).set({ ...f, updatedAt: new Date() }).where(eq(contentItems.id, itemId))
  await logEvents(db, [{ itemId, type: 'edited', byUser: me.id, fields }])
  revalidatePath('/seo/plan')
  return { ok: true }
}

// the Plan page in the header: every keyword sent for writing (and every one Claude flagged or couldn't write) goes back
// to review, in every month, for active clients. Claude hasn't started on them; ones being written stay.
export async function backToReview(from: string) {
  const me = await requireAccess('calendar', 'signoff')
  const to = safeBack('/seo/plan', from)
  const rows = await db.select({ id: contentItems.id, kind: contentItems.kind, status: contentItems.status, content: contentItems.content })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), inArray(contentItems.aiStatus, ['queued', 'flagged', 'failed']), inArray(contentItems.kind, WRITER_KINDS)))
  const ok = rows.filter((r) => itemRights(me, r.kind, r.status).edit && !(r.content ?? '').trim())
  if (!ok.length) go(to, 'err', 'Nothing to move back: no keywords are waiting to be written.')
  await db.update(contentItems).set({ aiStatus: null, aiNote: null, aiForce: false, approvedAt: null, approvedBy: null })
    .where(and(inArray(contentItems.id, ok.map((r) => r.id)), inArray(contentItems.aiStatus, ['queued', 'flagged', 'failed'])))
  await logEvents(db, ok.map((r) => ({ itemId: r.id, type: 'note', byUser: me.id, note: 'Moved back to review before anyone wrote it.' })))
  go(to, 'ok', `${plural(ok.length, 'keyword')} moved back to review. Tick the ones you want and send them for writing.`)
}
