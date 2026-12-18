'use server'
// What a client can do in the portal: approve or ask for changes, comment, answer onboarding steps, comment on the strategy.
// Each action checks the person belongs to that client, or is on the team (previewing) with the page access it takes.
import { redirect } from 'next/navigation'
import { withFlash } from '@/lib/flash'
import { revalidatePath } from 'next/cache'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients, comments, contentItems, onboardingSteps, strategyComments, strategyRounds, strategySections } from '@/db/schema'
import { requireUser, can, itemRights, type Me } from '@/lib/perm'
import { personName } from '@/lib/seo'
import { WorkflowError, clientDecision } from '@/lib/workflow'
import { VISIBLE } from '@/lib/portal'
import { clientStrategy, strategyDecision } from '@/lib/docflow'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const str = (fd: FormData, k: string, max = 5000) => String(fd.get(k) ?? '').trim().slice(0, max)
const member = (me: Me, clientId: string) => (me.agencyRole ? can(me, 'clients') : me.memberships.some((m) => m.clientId === clientId))
const slugOf = async (clientId: string) => (await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { slug: true } }))?.slug ?? ''

async function visibleItem(me: Me, id: string) {
  const it = await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) })
  if (!it || !member(me, it.clientId) || !VISIBLE.includes(it.status)) return go('/portal', 'err', 'That item isn’t available.')
  return { ...it, slug: await slugOf(it.clientId) }
}

// approve, or ask for changes; in a review session, open the next item waiting
export async function portalDecision(id: string, fd: FormData) {
  const me = await requireUser()
  const it = await visibleItem(me, id), here = `/portal/${it.slug}/items/${id}`, run = fd.get('run') === '1'
  const decision = fd.get('decision') === 'approved' ? 'approved' : 'changes_requested'
  try { await clientDecision(me, id, decision, str(fd, 'comment')) } catch (e) { if (e instanceof WorkflowError) return go(run ? `${here}?run=1` : here, 'err', e.message); throw e }
  const msg = decision === 'approved' ? 'Approved. Thank you!' : 'Thanks, we’ll make those changes'
  if (!run) return go(here, 'ok', msg)
  const [next] = await db.select({ id: contentItems.id }).from(contentItems).where(and(eq(contentItems.clientId, it.clientId), eq(contentItems.status, 'client_review'))).orderBy(asc(contentItems.period), asc(contentItems.publishDate)).limit(1)
  return next ? go(`/portal/${it.slug}/items/${next.id}?run=1`, 'ok', msg) : go(`/portal/${it.slug}/review`, 'ok', `${msg} That’s everything for now.`)
}

// a comment the team and the client can both see
export async function portalComment(id: string, fd: FormData) {
  const me = await requireUser()
  const it = await visibleItem(me, id), here = `/portal/${it.slug}/items/${id}`, body = str(fd, 'body')
  if (me.agencyRole && !itemRights(me, it.kind, it.status).comment) return go(here, 'err', 'You don’t have access to do that. A super admin can change it.')
  if (!body) return go(here, 'err', 'Write a comment first.')
  await db.insert(comments).values({ itemId: id, clientId: it.clientId, userId: me.id, author: personName(me), body, internal: false })
  return go(here, 'ok', 'Comment sent')
}

// a client's answer to one of their onboarding steps: save, mark done, or reopen
export async function answerStep(stepId: string, fd: FormData) {
  const me = await requireUser()
  const step = await db.query.onboardingSteps.findFirst({ where: eq(onboardingSteps.id, stepId) })
  if (!step || !member(me, step.clientId) || step.owner !== 'client' || (me.agencyRole && !can(me, 'onboarding', 'edit'))) return go('/portal', 'err', 'That step isn’t available.')
  const back = `/portal/${await slugOf(step.clientId)}/onboarding`, answer = str(fd, 'answer'), d = String(fd.get('done') ?? '')
  // passwords never belong here
  if (/\b(password|passwd|pwd)\s*[:=]/i.test(answer)) return go(back, 'err', 'Please don’t send passwords here. Add us as a user instead (see the step’s instructions).')
  const done = d === '1' ? true : d === 'undo' ? false : null
  await db.update(onboardingSteps).set({ answer: answer || null, answeredAt: answer ? new Date() : step.answeredAt, ...(done == null ? {} : { doneAt: done ? new Date() : null, doneBy: done ? me.id : null }) }).where(eq(onboardingSteps.id, stepId))
  return go(back, 'ok', done === true ? 'Thanks, that’s done' : done === false ? 'Reopened' : 'Saved')
}

// a comment on a strategy section the client can see
export async function portalStrategyComment(sectionId: string, fd: FormData) {
  const me = await requireUser()
  const s = await db.query.strategySections.findFirst({ where: eq(strategySections.id, sectionId) })
  // the client comments on the version they're shown (the one waiting for them, or the approved one)
  const shown = s && (await clientStrategy(s.clientId)).shown
  if (!s || !shown?.sections.some((x) => x.id === sectionId && x.clientVisible) || !member(me, s.clientId) || (me.agencyRole && !can(me, 'strategy', 'edit'))) return go('/portal', 'err', 'That section isn’t available.')
  const back = `/portal/${await slugOf(s.clientId)}/strategy`, body = str(fd, 'body')
  if (!body) return go(back, 'err', 'Write a comment first.')
  await db.insert(strategyComments).values({ sectionId, clientId: s.clientId, authorId: me.id, authorName: personName(me), fromTeam: !!me.agencyRole, body })
  return go(`${back}#s-${sectionId}`, 'ok', 'Comment sent. We’ll get back to you.')
}

// the client approving their strategy, or asking for changes (approvers only; the team previewing needs Client approvals: Edit)
export async function portalStrategyDecision(roundId: string, fd: FormData) {
  const me = await requireUser()
  const r = /^[0-9a-f-]{36}$/i.test(roundId) ? await db.query.strategyRounds.findFirst({ where: eq(strategyRounds.id, roundId), columns: { clientId: true } }) : undefined
  if (!r || !member(me, r.clientId)) return go('/portal', 'err', 'That strategy isn’t available.')
  const back = `/portal/${await slugOf(r.clientId)}/strategy`, approve = fd.get('decision') === 'approved'
  try { await strategyDecision(me, roundId, approve, str(fd, 'comment')) } catch (e) { if (e instanceof WorkflowError) return go(back, 'err', e.message); throw e }
  return go(back, 'ok', approve ? 'Approved. Thank you!' : 'Thanks, we’ll make those changes and send it back to you.')
}
