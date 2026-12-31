'use server'
// Strategies and monthly SEO reports going through their workflows (src/lib/docflow.ts, stage 3 of docs/SEO-SOP-SPEC.md).
// Each action checks page access first (Strategy, Monthly reports, QA: Sign off or Client approvals); docflow then checks
// the step and who may do it, and logs the move in workflow_log.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { clients, seoReports, strategyRounds, REPORT_NOTES } from '@/db/schema'
import { requireAccess, requireAgency, can } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { WorkflowError } from '@/lib/workflow'
import { markReportSent, newStrategyRound, refreshReport, reviewDoc, saveReport, startReport, strategyDecision, submitReport, submitStrategy } from '@/lib/docflow'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const isId = (v: string) => z.uuid().safeParse(v).success
const slugOf = async (clientId: string) => (await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { slug: true } }))?.slug
const stratPath = async (clientId: string) => `/seo/clients/${await slugOf(clientId)}/strategy`
const reportPath = async (r: { clientId: string; month: string }) => `/seo/clients/${await slugOf(r.clientId)}/reports/${r.month.slice(0, 7)}`
const ticks = (fd: FormData) => fd.getAll('tick').map(String)
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '')
// a WorkflowError is a message for the person; anything else is a real error
async function attempt<T>(back: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn() } catch (e) { if (e instanceof WorkflowError) return go(back, 'err', e.message); throw e }
}
// after approval the strategy's calendar is added to the plan (src/lib/strategyPlan.ts)
const plannedText = (n: number | null) =>
  n === null ? ' Its calendar couldn’t be added to the plan, so add the keywords with Choose from strategy.' : n ? ` ${n} ${n === 1 ? 'keyword' : 'keywords'} from its calendar went into the plan as Planned.` : ''
const where = (to: { step: { stepType: string; label: string } }, noun: string) =>
  to.step.stepType === 'client' ? 'It’s with the client now.' : to.step.stepType === 'work' ? 'It’s back with the writer.' : to.step.stepType === 'review' ? `It’s with ${to.step.label} now.` : noun === 'report' ? 'It’s in the client’s portal now.' : 'It’s locked.'

// ── strategy

export async function submitStrategyAction(clientId: string) {
  const me = await requireAccess('strategy')
  if (!isId(clientId) || !(await slugOf(clientId))) return go('/seo', 'err', 'That client no longer exists.')
  const back = await stratPath(clientId)
  const { to } = await attempt(back, () => submitStrategy(me, clientId))
  return go(back, 'ok', to.step.stepType === 'client' ? 'Sent to the client' : `Sent to ${to.step.label}`)
}

export async function newStrategyRoundAction(clientId: string) {
  const me = await requireAccess('strategy')
  if (!isId(clientId) || !(await slugOf(clientId))) return go('/seo', 'err', 'That client no longer exists.')
  const back = await stratPath(clientId)
  const r = await attempt(back, () => newStrategyRound(me, clientId))
  return go(back, 'ok', `Version ${r.round} started. The client sees the approved version until this one is approved.`)
}

async function roundOf(id: string) {
  const r = isId(id) ? await db.query.strategyRounds.findFirst({ where: eq(strategyRounds.id, id), columns: { clientId: true } }) : undefined
  return r ?? go('/seo/work?show=qa', 'err', 'That strategy version no longer exists.')
}

export async function reviewStrategyAction(roundId: string, stepKey: string, fd: FormData) {
  const me = await requireAccess('qa', 'signoff')
  const r = await roundOf(roundId), back = await stratPath(r.clientId), passed = text(fd, 'decision') === 'pass'
  const { to, planned } = await attempt(back, () => reviewDoc(me, 'strategy', roundId, stepKey, passed, ticks(fd), text(fd, 'comment')))
  return go(back, 'ok', `${passed ? 'Passed' : 'Sent back'}. ${where(to, 'strategy')}${to.status === 'approved' ? plannedText(planned) : ''}`)
}

// the client answered by email or phone: the team records it (Client approvals: Edit)
export async function recordStrategyDecision(roundId: string, fd: FormData) {
  const me = await requireAccess('approvals', 'edit')
  const r = await roundOf(roundId), back = await stratPath(r.clientId), approve = text(fd, 'decision') === 'approved'
  const { planned } = await attempt(back, () => strategyDecision(me, roundId, approve, text(fd, 'comment')))
  return go(back, 'ok', approve ? `Recorded: the client approved it. The strategy is locked.${plannedText(planned)}` : 'Recorded: the client asked for changes. It’s back with the writer.')
}

// ── monthly reports

async function reportOf(id: string) {
  const r = isId(id) ? await db.query.seoReports.findFirst({ where: eq(seoReports.id, id), columns: { clientId: true, month: true } }) : undefined
  return r ?? go('/seo/reports', 'err', 'That report no longer exists.')
}

export async function startReportAction(clientId: string, fd: FormData) {
  const me = await requireAccess('reports')
  const slug = isId(clientId) ? await slugOf(clientId) : undefined
  if (!slug) return go('/seo/reports', 'err', 'That client no longer exists.')
  const m = text(fd, 'month'), month = /^\d{4}-\d{2}$/.test(m) ? `${m}-01` : ''
  const back = text(fd, 'from') === 'overview' ? `/seo/reports${month ? `?m=${m}` : ''}` : `/seo/clients/${slug}/reports`
  const r = await attempt(back, () => startReport(me, clientId, month))
  return go(await reportPath(r), 'ok', 'Report started with that month’s numbers')
}

// save the overview and the notes under each section; with "then" = submit, send it to QA1 as well
export async function saveReportAction(id: string, fd: FormData) {
  const me = await requireAccess('reports')
  const r = await reportOf(id), back = await reportPath(r)
  const notes = Object.fromEntries(REPORT_NOTES.map((k) => [k, text(fd, `note_${k}`)]))
  await attempt(back, () => saveReport(me, id, text(fd, 'commentary'), notes))
  if (text(fd, 'then') !== 'submit') return go(back, 'ok', 'Report saved')
  const { to } = await attempt(back, () => submitReport(me, id))
  return go(back, 'ok', `Saved and sent to ${to.step.label}`)
}

export async function refreshReportAction(id: string) {
  const me = await requireAccess('reports')
  const r = await reportOf(id), back = await reportPath(r)
  await attempt(back, () => refreshReport(me, id))
  return go(back, 'ok', 'Numbers updated from the latest data')
}

export async function reviewReportAction(id: string, stepKey: string, fd: FormData) {
  const me = await requireAccess('qa', 'signoff')
  const r = await reportOf(id), back = await reportPath(r), passed = text(fd, 'decision') === 'pass'
  const { to } = await attempt(back, () => reviewDoc(me, 'report', id, stepKey, passed, ticks(fd), text(fd, 'comment')))
  return go(back, 'ok', `${passed ? 'Passed' : 'Sent back'}. ${where(to, 'report')}`)
}

// the report's link was emailed to the client (Monthly reports: Edit or Client approvals: Edit)
export async function markReportSentAction(id: string) {
  const me = await requireAgency()
  if (!can(me, 'reports', 'edit') && !can(me, 'approvals', 'edit')) return go('/seo/reports', 'err', 'You don’t have access to do that. A super admin can change it.')
  const r = await reportOf(id), back = await reportPath(r)
  await attempt(back, () => markReportSent(me, id))
  return go(back, 'ok', 'Marked as sent')
}
