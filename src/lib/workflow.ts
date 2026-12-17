// The only place a deliverable's status changes. It keeps the order: writer → Mark (QA) → Jaden (final QA) → client → published.
// Every change is written to status_log, so it shows in the item's history and can be undone for 10 minutes.
import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, clients, statusLog, qaReviews, approvals, comments, qaChecklists } from '@/db/schema'
import type { Me } from './perm'
import { isMkt } from './format'
import { STAFF_MOVES, QA2_NAME, personName } from './seo'
import { itemRights, canMove, PUBLISH_MOVES } from './access'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
export class WorkflowError extends Error {}
const no = (msg: string): never => { throw new WorkflowError(msg) }

async function lockItem(tx: Tx, id: string) {
  const [it] = await tx.select().from(contentItems).where(eq(contentItems.id, id)).for('update')
  return it ?? no('That deliverable no longer exists.')
}

async function setStatus(tx: Tx, it: typeof contentItems.$inferSelect, to: string, me: Me, via: string) {
  await tx.insert(statusLog).values({ itemId: it.id, fromStatus: it.status, toStatus: to, fromPublishedAt: it.publishedAt, fromPublishDate: it.publishDate, fromLiveUrl: it.liveUrl, byUser: me.id, via })
  await tx.update(contentItems).set({ status: to, updatedAt: new Date(), ...(to === 'published' && !it.publishedAt ? { publishedAt: new Date() } : {}) }).where(eq(contentItems.id, it.id))
}

async function note(tx: Tx, it: { id: string; clientId: string }, me: Me, body: string, internal: boolean) {
  await tx.insert(comments).values({ itemId: it.id, clientId: it.clientId, userId: me.id, author: personName(me), body, internal })
}

// a team member moving an item along by hand (start drafting, send to QA, mark published…)
export async function moveItem(me: Me, id: string, to: string) {
  if (!me.agencyRole) no('Only the team can do that.')
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!STAFF_MOVES[it.status]?.some(([s]) => s === to)) no(`It can’t go from “${it.status.replace('_', ' ')}” to “${to.replace('_', ' ')}” by hand.`)
    // page access: publishing moves need Publishing: Edit, every other move Edit on the deliverable's page
    if (!canMove(itemRights(me, it.kind, it.status), to)) no(PUBLISH_MOVES.includes(to) ? 'That step needs Publishing: Edit. A super admin can change your access.' : 'Moving it needs Edit on this kind of deliverable. A super admin can change your access.')
    if (to === 'published' && it.kind !== 'gbp' && !it.liveUrl) no('Add the live URL under Edit details before marking it published.')
    await setStatus(tx, it, to, me, 'team')
    return it
  })
}

// Mark's check: every box ticked to pass; a reason to send it back
export async function qaReview(me: Me, id: string, passed: boolean, ticked: number[], comment: string) {
  if (!me.agencyRole || !me.firstReviewer) no('Only the first QA reviewer can do this check.')
  const why = comment.trim()
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (isMkt(it.kind)) no('Marketing deliverables are checked in Marketing QA.')
    if (!itemRights(me, it.kind, it.status).signoff) no('Signing off needs QA: Sign off. A super admin can change your access.')
    if (it.status !== 'internal_qa') no('This one isn’t waiting for QA any more.')
    if (!passed && !why) no('Say what needs fixing.')
    const list = (await tx.select().from(qaChecklists).where(eq(qaChecklists.kind, it.kind)))[0]?.items ?? []
    const checklist = Object.fromEntries(list.map((c, n) => [c, ticked.includes(n)]))
    if (passed && Object.values(checklist).some((v) => !v)) no('Tick every checklist item to pass it.')
    await setStatus(tx, it, passed ? 'final_qa' : 'qa_failed', me, 'qa')
    await tx.insert(qaReviews).values({ itemId: it.id, clientId: it.clientId, reviewerId: me.id, stage: 'qa', passed, checklist, comment: why || null })
    if (why) await note(tx, it, me, `QA: ${why}`, true)
    return { ...it, status: passed ? 'final_qa' : 'qa_failed' }
  })
}

// Jaden's check: to the client, or straight to approved when the client doesn't approve SEO work
export async function finalReview(me: Me, id: string, passed: boolean, comment: string) {
  if (!me.agencyRole || !me.finalReviewer) no(`Only ${QA2_NAME} (the final reviewer) can do final QA.`)
  const why = comment.trim()
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!itemRights(me, it.kind, it.status).signoff) no('Signing off needs QA: Sign off. A super admin can change your access.')
    if (it.status !== 'final_qa') no('This one isn’t waiting for final QA any more.')
    if (!passed && !why) no('Say what needs fixing.')
    const [c] = await tx.select({ seo: clients.seoClientApproval, mkt: clients.marketingClientApproval }).from(clients).where(eq(clients.id, it.clientId))
    const skips = isMkt(it.kind) ? c?.mkt === false : c?.seo === false
    const to = !passed ? 'qa_failed' : skips ? 'approved' : 'client_review'
    await setStatus(tx, it, to, me, 'final')
    await tx.insert(qaReviews).values({ itemId: it.id, clientId: it.clientId, reviewerId: me.id, stage: 'final', passed, comment: why || null })
    if (why) await note(tx, it, me, `Final QA: ${why}`, true)
    return { ...it, status: to }
  })
}

// Diego's check on marketing deliverables: to the client, or straight to approved when the client doesn't approve marketing work
export async function marketingReview(me: Me, id: string, passed: boolean, ticked: number[], comment: string) {
  if (!me.agencyRole || !me.marketingReviewer) no('Only the marketing reviewer (Diego) can do this check.')
  const why = comment.trim()
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!isMkt(it.kind)) no('SEO deliverables go through SEO QA.')
    if (!itemRights(me, it.kind, it.status).signoff) no('Marketing QA needs Marketing Hub access. A super admin can change it.')
    if (it.status !== 'internal_qa') no('This one isn’t waiting for QA any more.')
    if (!passed && !why) no('Say what needs fixing.')
    const list = (await tx.select().from(qaChecklists).where(eq(qaChecklists.kind, it.kind)))[0]?.items ?? []
    const checklist = Object.fromEntries(list.map((c, n) => [c, ticked.includes(n)]))
    if (passed && Object.values(checklist).some((v) => !v)) no('Tick every checklist item to pass it.')
    const [c] = await tx.select({ mkt: clients.marketingClientApproval }).from(clients).where(eq(clients.id, it.clientId))
    const to = !passed ? 'qa_failed' : c?.mkt === false ? 'approved' : 'client_review'
    await setStatus(tx, it, to, me, 'marketing')
    await tx.insert(qaReviews).values({ itemId: it.id, clientId: it.clientId, reviewerId: me.id, stage: 'marketing', passed, checklist, comment: why || null })
    if (why) await note(tx, it, me, `Marketing QA: ${why}`, true)
    return { ...it, status: to }
  })
}

// the client's answer: from the portal, or recorded by the team when the client replied by email
export async function clientDecision(me: Me, id: string, decision: 'approved' | 'changes_requested', comment: string) {
  const why = comment.trim()
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    const approver = me.memberships.some((m) => m.clientId === it.clientId && m.role === 'approver')
    if (!me.agencyRole && !approver) no('You can’t approve content for this account.')
    if (me.agencyRole && !itemRights(me, it.kind, it.status).client) no('Recording the client’s answer needs Client approvals: Edit. A super admin can change your access.')
    if (it.status !== 'client_review') no('This one isn’t waiting for the client any more.')
    if (decision === 'changes_requested' && !why) no('Say what needs to change.')
    await setStatus(tx, it, decision, me, 'review')
    await tx.insert(approvals).values({ itemId: it.id, clientId: it.clientId, userId: me.id, decision, comment: why || null })
    if (why) await note(tx, it, me, why, false)
    return { ...it, status: decision }
  })
}

// take back your own last status change, within 10 minutes
export async function undoLast(me: Me, id: string) {
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    const [last] = await tx.select().from(statusLog).where(eq(statusLog.itemId, id)).orderBy(desc(statusLog.id)).limit(1)
    if (!last || last.undone || last.byUser !== me.id || last.toStatus !== it.status || Date.now() - last.createdAt.getTime() > 10 * 60_000) no('There’s nothing of yours to undo on this one.')
    if (!mayRedo(me, it.kind, last!)) no('Your access has changed since, so you can’t undo that step.')
    await tx.update(contentItems).set({ status: last!.fromStatus ?? 'planned', publishedAt: last!.fromPublishedAt, publishDate: last!.fromPublishDate, liveUrl: last!.fromLiveUrl, updatedAt: new Date() }).where(eq(contentItems.id, id))
    await tx.update(statusLog).set({ undone: true }).where(eq(statusLog.id, last!.id))
    // a QA pass/fail or client decision taken back is removed from the record too
    if (last!.via === 'qa' || last!.via === 'final' || last!.via === 'marketing') {
      const [r] = await tx.select({ id: qaReviews.id }).from(qaReviews).where(and(eq(qaReviews.itemId, id), eq(qaReviews.reviewerId, me.id))).orderBy(desc(qaReviews.createdAt)).limit(1)
      if (r) await tx.delete(qaReviews).where(eq(qaReviews.id, r.id))
    }
    if (last!.via === 'review') {
      const [a] = await tx.select({ id: approvals.id }).from(approvals).where(and(eq(approvals.itemId, id), eq(approvals.userId, me.id))).orderBy(desc(approvals.createdAt)).limit(1)
      if (a) await tx.delete(approvals).where(eq(approvals.id, a.id))
    }
    return { ...it, status: last!.fromStatus ?? 'planned' }
  })
}

// can this person undo the item's last change? (for showing the Undo button)
export async function canUndo(me: Me, it: { id: string; kind: string; status: string }) {
  const [last] = await db.select().from(statusLog).where(eq(statusLog.itemId, it.id)).orderBy(desc(statusLog.id)).limit(1)
  return !!last && !last.undone && last.byUser === me.id && last.toStatus === it.status && Date.now() - last.createdAt.getTime() <= 10 * 60_000 && mayRedo(me, it.kind, last)
}

// undoing a step takes the same access as taking it (page access may have changed in the meantime)
function mayRedo(me: Me, kind: string, last: typeof statusLog.$inferSelect) {
  const r = itemRights(me, kind, last.fromStatus ?? 'planned')
  if (last.via === 'qa' || last.via === 'final' || last.via === 'marketing') return r.signoff
  if (last.via === 'review') return !me.agencyRole || r.client
  return canMove(r, last.toStatus)
}

