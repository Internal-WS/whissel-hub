// The only place a deliverable's status changes (the nightly sheets sync and the nightly publish-on-date job aside). SEO
// deliverables follow their workflow (stored as data, src/lib/flow.ts): Planned → Ready to write (the Plan page) → Writing
// (when its first article is saved) → QA1 (a peer) → QA2 → Final QA → client → approved → published, as the workflow says.
// Marketing deliverables keep their own order: writer → Diego → client. Every change is written to status_log, so it
// shows in the item's History and can be undone for 10 minutes; a database trigger keeps the item's step in line.
import 'server-only'
import { cache } from 'react'
import { after } from 'next/server'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentImages, contentItems, clients, statusLog, qaReviews, approvals, comments, qaChecklists, users } from '@/db/schema'
import type { Me } from './perm'
import { isMkt } from './format'
import { articleFor, docImages } from './article'
import { hasIntent, movesFor, NOT_STARTED, SUBMIT_FROM, personName } from './seo'
import { aiCheck, aiReady, itemText, lastAiReview, reviewHash } from './aiReview'
import { can, itemRights, canMove, PUBLISH_MOVES } from './access'
import { loadFlows, flowOf, stepOf, follow, submitTo, ownsStep, ownerText, writerOf, workStatuses, type Flow } from './flow'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Item = typeof contentItems.$inferSelect
// who made a change: a person, or nobody (a job). Only the id is stored.
type By = { id: string } | null
export class WorkflowError extends Error {}
const no = (msg: string): never => { throw new WorkflowError(msg) }

// the workflows, read once per request
export const flows = cache(() => loadFlows(db))
// QA decisions recorded by status_log.via, so an undo takes the review back too
const REVIEW_VIA = ['qa1', 'qa2', 'final_qa', 'marketing']

async function lockItem(tx: Tx, id: string) {
  const [it] = await tx.select().from(contentItems).where(eq(contentItems.id, id)).for('update')
  return it ?? no('That deliverable no longer exists.')
}

async function setStatus(tx: Tx, it: Item, to: string, by: By, via: string, also: Partial<typeof contentItems.$inferInsert> = {}) {
  await tx.insert(statusLog).values({ itemId: it.id, fromStatus: it.status, toStatus: to, fromPublishedAt: it.publishedAt, fromPublishDate: it.publishDate, fromLiveUrl: it.liveUrl, byUser: by?.id ?? null, via })
  await tx.update(contentItems).set({ ...also, status: to, updatedAt: new Date(), ...(to === 'published' && !it.publishedAt ? { publishedAt: new Date() } : {}) }).where(eq(contentItems.id, it.id))
}
const hasText = (it: Pick<Item, 'kind' | 'content' | 'body'>) => !!(it.kind === 'gbp' ? it.body : it.content)?.trim()

async function note(tx: Tx, it: { id: string; clientId: string }, me: Me, body: string, internal: boolean) {
  await tx.insert(comments).values({ itemId: it.id, clientId: it.clientId, userId: me.id, author: personName(me), body, internal })
}

// does this client skip the approval step for this kind of work?
async function skipsClient(tx: Tx, it: Item) {
  const [c] = await tx.select({ seo: clients.seoClientApproval, mkt: clients.marketingClientApproval }).from(clients).where(eq(clients.id, it.clientId))
  return isMkt(it.kind) ? c?.mkt === false : c?.seo === false
}

async function flowFor(it: Item) {
  return flowOf(await flows(), it) ?? no('This deliverable isn’t on a workflow. A super admin can check Agency Hub → Workflows.')
}

// who sent it on from writing, for "anyone with QA sign-off except the writer"
export async function writerOfItem(q: Pick<typeof db, 'select'>, itemId: string, all: Flow[]) {
  const log = await q.select({ fromStatus: statusLog.fromStatus, toStatus: statusLog.toStatus, byUser: statusLog.byUser, undone: statusLog.undone }).from(statusLog).where(eq(statusLog.itemId, itemId)).orderBy(asc(statusLog.id))
  return writerOf(log, workStatuses(all))
}
// the same for many deliverables at once (the QA queue)
export async function writersOf(itemIds: string[], all: Flow[]) {
  const out = new Map<string, string | null>()
  if (!itemIds.length) return out
  const log = await db.select({ itemId: statusLog.itemId, fromStatus: statusLog.fromStatus, toStatus: statusLog.toStatus, byUser: statusLog.byUser, undone: statusLog.undone })
    .from(statusLog).where(inArray(statusLog.itemId, itemIds)).orderBy(asc(statusLog.id))
  const work = workStatuses(all)
  for (const id of itemIds) out.set(id, writerOf(log.filter((e) => e.itemId === id), work))
  return out
}

// a blog leaves planning only once its search intent is chosen (it's agreed with the client when it's planned)
const needsIntent = (it: { status: string; kind: string; intent: string | null }) => {
  if (it.status === 'planned' && hasIntent(it.kind) && !it.intent) no('Choose its search intent first: a blog can’t leave planning without one.')
}

// ───────────────────────────── planning: Ready to write and back
// approved for writing on the Plan pages (Content calendar: Sign off, checked by the caller, and Edit on the deliverable):
// planned keywords with no article yet. Blogs need their search intent. `force` is "Write anyway" on a flagged one (the
// writer is told the team checked the overlap). Returns the ids that moved.
export async function toReady(me: Me, ids: string[], opts: { force?: boolean; via?: string } = {}) {
  if (!me.agencyRole) no('Only the team can do that.')
  const moved: string[] = []
  for (const id of ids) {
    await db.transaction(async (tx) => {
      const it = await lockItem(tx, id)
      if (it.status !== 'planned' || hasText(it) || !itemRights(me, it.kind, it.status).edit || (hasIntent(it.kind) && !it.intent)) return
      const force = !!opts.force && it.aiStatus === 'flagged'
      await setStatus(tx, it, 'ready', me, opts.via ?? 'plan', { approvedAt: new Date(), approvedBy: me.id, aiStatus: null, aiNote: force ? it.aiNote : null, aiForce: force })
      moved.push(id)
    })
  }
  return moved
}

// back to planning before anyone wrote it: taken back on the Plan page, or handed back with a reason (flagged by Claude,
// in the API writer or through the connector's flag_keyword). Not while the API writer is on it unless it's the one
// handing it back (`fromWriter`). Returns the ids that moved.
export async function backToPlan(by: By, ids: string[], via: string, flag?: { note: string; fromWriter?: boolean }) {
  const moved: string[] = []
  for (const id of ids) {
    await db.transaction(async (tx) => {
      const it = await lockItem(tx, id)
      if (it.status !== 'ready' || hasText(it) || (it.aiStatus === 'writing' && !flag?.fromWriter)) return
      await setStatus(tx, it, 'planned', by, via, { approvedAt: null, approvedBy: null, aiForce: false, aiStatus: flag ? 'flagged' : null, aiNote: flag ? flag.note.slice(0, 4500) : null })
      moved.push(id)
    })
  }
  return moved
}

// the first article saved (in the hub, through the connector or by the API writer): Planned or Ready to write → Writing.
// A blog without a search intent stays at Planned (it can't leave planning without one). Returns the status it's at.
export async function startWriting(by: By, id: string, via: string) {
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!NOT_STARTED.includes(it.status) || !hasText(it) || (hasIntent(it.kind) && !it.intent)) return it.status
    await setStatus(tx, it, 'drafting', by, via, ['queued', 'flagged', 'failed'].includes(it.aiStatus ?? '') ? { aiStatus: null, aiNote: null } : {})
    return 'drafting'
  })
}

// ───────────────────────────── by hand
// a team member moving an item by hand (pull back to writing, mark scheduled or published; marketing: start creating).
// `via` is 'app:Claude' (or another app) when it comes through the connector, so the History says so.
export async function moveItem(me: Me, id: string, to: string, via = 'team') {
  if (!me.agencyRole) no('Only the team can do that.')
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (to !== 'planned') needsIntent(it)
    if (!movesFor(it.status, it.kind).some(([s]) => s === to)) no(`It can’t go from “${it.status.replace('_', ' ')}” to “${to.replace('_', ' ')}” by hand.`)
    // page access: publishing moves need Publishing: Edit, every other move Edit on the deliverable's page
    if (!canMove(itemRights(me, it.kind, it.status), to)) no(PUBLISH_MOVES.includes(to) ? 'That step needs Publishing: Edit. A super admin can change your access.' : 'Moving it needs Edit on this kind of deliverable. A super admin can change your access.')
    if (to === 'published' && it.kind !== 'gbp' && !it.liveUrl) no('Add the live URL before marking it published.')
    await setStatus(tx, it, to, me, via)
    return it
  })
}

// the writer sending it on: SEO work goes where its workflow says (QA1, or back to the client after their changes);
// marketing work goes to Diego
// `via` is who pressed it: 'team' in the hub, 'app:Claude' (or Grok) when the connector sends a draft on
export async function submitItem(me: Me, id: string, via = 'team') {
  if (!me.agencyRole) no('Only the team can do that.')
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!SUBMIT_FROM.includes(it.status)) no('It’s already past writing.')
    needsIntent(it)
    if (!itemRights(me, it.kind, it.status).edit) no('Sending it on needs Edit on this kind of deliverable. A super admin can change your access.')
    let to = 'internal_qa'
    if (!isMkt(it.kind)) {
      const flow = await flowFor(it)
      // new pages and GBP posts go to QA with a photo (from the client's library, or one in the article); a refresh's page
      // already has its own, and videos need none
      if (flow.key !== 'refresh' && it.kind !== 'video' && !(await tx.select({ id: contentImages.id }).from(contentImages).where(eq(contentImages.itemId, it.id)).limit(1)).length
        && !(it.kind !== 'gbp' && docImages(articleFor(it)).length)) {
        no('Add a photo first: pick one from the client’s image library on this page (Images), then send it on.')
      }
      to = (submitTo(flow, it.status, await skipsClient(tx, it)) ?? no('Its workflow has no step after writing. A super admin can check Agency Hub → Workflows.')).status
    }
    await setStatus(tx, it, to, me, via)
    return { ...it, status: to }
  })
}

// once something reaches QA1, the AI checks it against the strategy brief after the response has gone out (unless this
// exact text was already checked). Used by the hub's Send button and by the connector.
export function aiCheckSoon(it: typeof contentItems.$inferSelect) {
  if (it.status !== 'peer_qa' || !aiReady() || !itemText(it)) return
  after(async () => {
    try {
      const now = await db.query.contentItems.findFirst({ where: eq(contentItems.id, it.id) })
      if (now && now.status === 'peer_qa' && (await lastAiReview(db, it.id))?.contentHash !== reviewHash(now)) await aiCheck(db, it.id, null)
    } catch (e) { console.error('Automatic AI check failed', e) }
  })
}

// a QA step's decision (QA1, QA2, Final QA): only its owners, with QA: Sign off; every checklist box ticked to pass,
// a note to send it back (to the writer, as the workflow says)
export async function reviewItem(me: Me, id: string, stepKey: string, passed: boolean, ticked: number[], comment: string) {
  if (!me.agencyRole) no('Only the team can do QA.')
  const why = comment.trim().slice(0, 5000), all = await flows()
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (isMkt(it.kind)) no('Marketing deliverables are checked in Marketing QA.')
    const flow = await flowFor(it), step = stepOf(flow, it.status)
    if (!step || step.key !== stepKey || step.stepType !== 'review') no('This one isn’t waiting for that check any more.')
    if (!itemRights(me, it.kind, it.status).signoff) no('Signing off needs QA: Sign off. A super admin can change your access.')
    const writer = await writerOfItem(tx, it.id, all)
    if (!ownsStep(me, step!, writer)) {
      if (step!.owner.rule === 'signoff_not_author') no(`You sent this one to QA, so someone else does ${step!.label}.`)
      const names = step!.owner.users?.length ? await tx.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, step!.owner.users)) : []
      no(`${step!.label} is done by ${ownerText(step!, (uid) => personName(names.find((u) => u.id === uid)) || 'someone')}. A super admin can change that on Workflows.`)
    }
    if (!passed && !why) no('Say what needs fixing.')
    const list = step!.checklist ? (await tx.select().from(qaChecklists).where(and(eq(qaChecklists.kind, it.kind), eq(qaChecklists.stage, step!.key))))[0]?.items ?? [] : []
    const checklist = Object.fromEntries(list.map((c, n) => [c, ticked.includes(n)]))
    if (passed && Object.values(checklist).some((v) => !v)) no('Tick every checklist item to pass it.')
    const to = follow(flow, step!, passed ? 'pass' : 'fail', await skipsClient(tx, it)) ?? no('The workflow has no next step from here. A super admin can check Agency Hub → Workflows.')
    await setStatus(tx, it, to.status, me, step!.key)
    await tx.insert(qaReviews).values({ itemId: it.id, clientId: it.clientId, reviewerId: me.id, stage: step!.key, passed, checklist, comment: why || null })
    if (why) await note(tx, it, me, `${step!.label}: ${why}`, true)
    return { ...it, status: to.status, was: it.status, label: step!.label, next: to.step.label }
  })
}

// Diego's check on marketing deliverables: to the client, or straight to approved when the client doesn't approve marketing work
export async function marketingReview(me: Me, id: string, passed: boolean, ticked: number[], comment: string) {
  if (!me.agencyRole || !me.marketingReviewer) no('Only the marketing reviewer (Diego) can do this check.')
  const why = comment.trim().slice(0, 5000)
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    if (!isMkt(it.kind)) no('SEO deliverables go through SEO QA.')
    if (!itemRights(me, it.kind, it.status).signoff) no('Marketing QA needs Marketing Hub access. A super admin can change it.')
    if (it.status !== 'internal_qa') no('This one isn’t waiting for QA any more.')
    if (!passed && !why) no('Say what needs fixing.')
    const list = (await tx.select().from(qaChecklists).where(and(eq(qaChecklists.kind, it.kind), eq(qaChecklists.stage, 'marketing'))))[0]?.items ?? []
    const checklist = Object.fromEntries(list.map((c, n) => [c, ticked.includes(n)]))
    if (passed && Object.values(checklist).some((v) => !v)) no('Tick every checklist item to pass it.')
    const to = !passed ? 'qa_failed' : (await skipsClient(tx, it)) ? 'approved' : 'client_review'
    await setStatus(tx, it, to, me, 'marketing')
    await tx.insert(qaReviews).values({ itemId: it.id, clientId: it.clientId, reviewerId: me.id, stage: 'marketing', passed, checklist, comment: why || null })
    if (why) await note(tx, it, me, `Marketing QA: ${why}`, true)
    return { ...it, status: to }
  })
}

// the client's answer: from the portal, or recorded by the team when the client replied by email
export async function clientDecision(me: Me, id: string, decision: 'approved' | 'changes_requested', comment: string) {
  const why = comment.trim().slice(0, 5000)
  return db.transaction(async (tx) => {
    const it = await lockItem(tx, id)
    const approver = me.memberships.some((m) => m.clientId === it.clientId && m.role === 'approver')
    if (!me.agencyRole && !approver) no('You can’t approve content for this account.')
    if (me.agencyRole && !itemRights(me, it.kind, it.status).client) no('Recording the client’s answer needs Client approvals: Edit. A super admin can change your access.')
    if (it.status !== 'client_review') no('This one isn’t waiting for the client any more.')
    if (decision === 'changes_requested' && !why) no('Say what needs to change.')
    // SEO work goes where its workflow sends it (approved, or back to the writer); marketing work the same, by hand
    let to: string = decision
    const flow = isMkt(it.kind) ? null : flowOf(await flows(), it), step = flow && stepOf(flow, it.status)
    if (flow && step) to = follow(flow, step, decision === 'approved' ? 'pass' : 'client_changes', false)?.status ?? decision
    await setStatus(tx, it, to, me, 'review')
    await tx.insert(approvals).values({ itemId: it.id, clientId: it.clientId, userId: me.id, decision, comment: why || null })
    if (why) await note(tx, it, me, why, false)
    return { ...it, status: to }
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
    if (REVIEW_VIA.includes(last!.via ?? '')) {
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
  if (REVIEW_VIA.includes(last.via ?? '')) return r.signoff
  if (last.via === 'review') return !me.agencyRole || r.client
  if (last.via === 'plan') return can(me, 'calendar', 'signoff') && r.edit // Ready to write and back
  if (last.fromStatus && SUBMIT_FROM.includes(last.fromStatus) && !movesFor(last.fromStatus, kind).some(([s]) => s === last.toStatus)) return r.edit // sent on from writing
  return canMove(r, last.toStatus)
}
