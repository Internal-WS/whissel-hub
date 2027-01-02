// Strategies and monthly SEO reports going through their workflows (stage 3 of docs/SEO-SOP-SPEC.md): the same steps and
// rules as deliverables (src/lib/flow.ts reads the workflows), for documents that aren't deliverables. Strategy: writer →
// QA1 → QA2 → Final QA → the client → locked. Monthly report: writer → QA1 → QA2 → Final QA → the portal.
// Every move is checked here and written to workflow_log. Callers (src/actions/docs.ts, the portal) turn WorkflowError
// into a message.
import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { clients, qaChecklists, seoReports, strategyRounds, strategySections, workflowLog, REPORT_NOTES, type ReportNotes, type StrategySnapshot } from '@/db/schema'
import { can, type Me } from './perm'
import { hiddenIds, notHidden } from './hidden'
import { WorkflowError, flows } from './workflow'
import { flowOf, follow, liveFlows, ownsStep, stepOf, submitTo, type Flow } from './flow'
import { mParam, monthLabel, thisMonth } from './seo'
import { reportFigures } from './reportData'
import { planFromStrategy } from './strategyPlan'

export type Subject = 'strategy' | 'report'
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Round = typeof strategyRounds.$inferSelect
type Report = typeof seoReports.$inferSelect
const no = (msg: string): never => { throw new WorkflowError(msg) }
const PAGE = { strategy: 'strategy', report: 'reports' } as const
const NAME = { strategy: 'strategy', report: 'report' } as const

// an approved strategy's calendar goes into the plan (src/lib/strategyPlan.ts), in its own savepoint: if that fails the
// approval still stands, the error goes to Sentry and the team adds the keywords with Choose from strategy instead
async function planApproved(tx: Tx, clientId: string): Promise<number | null> {
  try { return (await tx.transaction((sp) => planFromStrategy(sp, clientId, { write: true }))).rows.length }
  catch (e) { console.error('[strategy] adding the approved calendar to the plan failed', e); Sentry.captureException(e); return null }
}

// the version a strategy round or report is on, or the live one for something new
export async function docFlow(subject: Subject, row?: { workflowId: string | null; workflowVersion: number | null } | null): Promise<Flow | null> {
  const all = await flows()
  return (row && flowOf(all, row)) || liveFlows(all).find((f) => f.key === subject) || null
}

async function log(tx: Tx, subject: Subject, row: { id: string; clientId: string }, from: string | null, to: string, me: Me | null,
  extra: { step?: string; passed?: boolean; checklist?: Record<string, boolean>; note?: string | null; byName?: string } = {}) {
  await tx.insert(workflowLog).values({
    subject, subjectId: row.id, clientId: row.clientId, fromStatus: from, toStatus: to, step: extra.step ?? null, passed: extra.passed ?? null,
    checklist: extra.checklist ?? null, note: extra.note || null, byUser: me?.id ?? null, byName: extra.byName ?? (me ? me.name || me.username : null),
  })
}

// ── strategy

export async function currentRound(clientId: string, q: Pick<typeof db, 'select'> = db) {
  const [r] = await q.select().from(strategyRounds).where(eq(strategyRounds.clientId, clientId)).orderBy(desc(strategyRounds.round)).limit(1)
  return r ?? null
}
// the strategy's place in its workflow; its sections can be changed only while it's with the writer (or never sent)
export async function strategyState(clientId: string) {
  const round = await currentRound(clientId)
  const flow = await docFlow('strategy', round), step = flow && round ? stepOf(flow, round.status) : null
  return { round, flow, step, editable: !round || step?.stepType === 'work' }
}
// the strategy as the team's Strategy tab shows it: the live sections while it's with the writer (or before any version
// was sent), else the copy that was sent on. The page and the connector's get_client_strategy both read it here.
export async function teamStrategy(clientId: string) {
  const [live, state] = await Promise.all([
    db.select().from(strategySections).where(eq(strategySections.clientId, clientId)).orderBy(asc(strategySections.position)),
    strategyState(clientId),
  ])
  const { round, editable } = state
  const sections = editable || !round ? live : round.sections.map((s) => ({ ...s, updatedAt: null, updatedBy: null }))
  return { ...state, sections, fromLive: editable || !round }
}
// for the section actions: why the strategy can't be changed now, or null
export async function strategyLocked(clientId: string) {
  const s = await strategyState(clientId)
  if (s.editable) return null
  return s.round?.status === 'approved' ? 'The strategy is locked: the client approved it. Start a new version to change it.'
    : `The strategy is with ${s.step?.label ?? 'QA'} now. It can be changed again if it’s sent back.`
}
// the strategy to plan from: the version the client approved, or, before there is one, the sections as they are now
export async function strategyToPlan(clientId: string) {
  const [r] = await db.select().from(strategyRounds).where(and(eq(strategyRounds.clientId, clientId), eq(strategyRounds.status, 'approved'))).orderBy(desc(strategyRounds.round)).limit(1)
  if (r) return { approved: true, round: r.round, at: r.lockedAt ?? r.createdAt, sections: r.sections.map((x) => ({ title: x.title, body: x.body })) }
  const live = await db.select({ title: strategySections.title, body: strategySections.body, updatedAt: strategySections.updatedAt }).from(strategySections).where(eq(strategySections.clientId, clientId)).orderBy(asc(strategySections.position))
  return { approved: false, round: null, at: live.reduce<Date | null>((a, x) => (!a || x.updatedAt > a ? x.updatedAt : a), null), sections: live.map((x) => ({ title: x.title, body: x.body })) }
}

// what the client sees: the round waiting for them, or else the last locked one
export async function clientStrategy(clientId: string) {
  const rounds = await db.select().from(strategyRounds).where(eq(strategyRounds.clientId, clientId)).orderBy(desc(strategyRounds.round))
  const waiting = rounds[0]?.status === 'client_review' ? rounds[0] : null
  return { waiting, shown: waiting ?? rounds.find((r) => r.status === 'approved') ?? null }
}

async function lockRound(tx: Tx, id: string) {
  const [r] = await tx.select().from(strategyRounds).where(eq(strategyRounds.id, id)).for('update').limit(1)
  return r ?? no('That strategy version no longer exists.')
}

// the writer sending the strategy on (to QA1, or after the client asked for changes, back to the client)
export async function submitStrategy(me: Me, clientId: string) {
  if (!can(me, 'strategy', 'edit')) no('Sending the strategy on needs Strategy: Edit.')
  return db.transaction(async (tx) => {
    let round: Round | null = await currentRound(clientId, tx)
    if (round) round = await lockRound(tx, round.id)
    const flow = await docFlow('strategy', round) ?? no('The strategy workflow is missing. Run the database update (pnpm db:migrate).')
    if (!round) {
      ;[round] = await tx.insert(strategyRounds).values({ clientId, round: 1, workflowId: flow.id, workflowVersion: flow.version, createdBy: me.id }).returning()
    }
    const r = round!
    if (r.status === 'approved') no('The strategy is locked. Start a new version to change it.')
    const to = submitTo(flow, r.status, false) ?? no(`The strategy is with ${stepOf(flow, r.status)?.label ?? 'someone else'} now.`)
    const sections = await tx.select().from(strategySections).where(eq(strategySections.clientId, clientId)).orderBy(asc(strategySections.position))
    if (!sections.some((s) => s.body.trim())) no('Write the strategy first: every section is empty.')
    const snapshot: StrategySnapshot = sections.map((s) => ({ id: s.id, title: s.title, body: s.body, clientVisible: s.clientVisible }))
    await tx.update(strategyRounds).set({ status: to.status, sections: snapshot, submittedBy: me.id, submittedAt: new Date(), updatedAt: new Date() }).where(eq(strategyRounds.id, r.id))
    await log(tx, 'strategy', r, r.status, to.status, me)
    return { to, round: r }
  })
}

// changing a locked strategy: a new version, back with the writer (the client keeps seeing the locked one meanwhile)
export async function newStrategyRound(me: Me, clientId: string) {
  if (!can(me, 'strategy', 'edit')) no('Starting a new version needs Strategy: Edit.')
  return db.transaction(async (tx) => {
    const cur = await currentRound(clientId, tx)
    if (!cur || cur.status !== 'approved') no('Only a locked strategy needs a new version: this one can still be changed.')
    const flow = await docFlow('strategy') ?? no('The strategy workflow is missing.')
    const [r] = await tx.insert(strategyRounds).values({ clientId, round: cur!.round + 1, workflowId: flow.id, workflowVersion: flow.version, createdBy: me.id }).returning()
    await log(tx, 'strategy', r, null, 'drafting', me, { note: `Version ${r.round} started` })
    return r
  })
}

// the client's answer: approved (locked), or changes (back to the writer). From the portal (an approver of this client),
// or recorded by the team for an answer given by email or phone (Client approvals: Edit)
export async function strategyDecision(me: Me, roundId: string, approve: boolean, comment: string) {
  const why = comment.trim().slice(0, 5000)
  return db.transaction(async (tx) => {
    const r = await lockRound(tx, roundId)
    if (!me.agencyRole && !me.memberships.some((m) => m.clientId === r.clientId && m.role === 'approver')) no('You can’t approve the strategy for this account.')
    if (me.agencyRole && !can(me, 'approvals', 'edit')) no('Recording the client’s answer needs Client approvals: Edit.')
    if (r.status !== 'client_review') no('The strategy isn’t waiting for the client any more.')
    if (!approve && !why) no('Say what needs to change.')
    const flow = await docFlow('strategy', r), step = flow && stepOf(flow, r.status)
    const to = (flow && step && follow(flow, step, approve ? 'pass' : 'client_changes', false)) ?? no('The strategy workflow is missing a step.')
    await tx.update(strategyRounds).set({ status: to.status, lockedAt: approve ? new Date() : null, updatedAt: new Date() }).where(eq(strategyRounds.id, r.id))
    await log(tx, 'strategy', r, r.status, to.status, me, { step: 'client', passed: approve, note: why, byName: me.agencyRole ? `${me.name || me.username}, recorded for the client` : me.name || me.email })
    const planned = to.status === 'approved' ? await planApproved(tx, r.clientId) : 0
    return { to, round: r, planned }
  })
}

// ── monthly reports

export async function lockReport(tx: Tx, id: string) {
  const [r] = await tx.select().from(seoReports).where(eq(seoReports.id, id)).for('update').limit(1)
  return r ?? no('That report no longer exists.')
}
async function workStep(r: Report) {
  const flow = await docFlow('report', r), step = flow && stepOf(flow, r.status)
  if (!flow || step?.stepType !== 'work') no(`The report is with ${step?.label ?? 'someone else'} now. It can be changed again if it’s sent back.`)
  return flow!
}

export async function startReport(me: Me, clientId: string, month: string) {
  if (!can(me, 'reports', 'edit')) no('Starting a report needs Monthly reports: Edit.')
  if (!/^\d{4}-\d{2}-01$/.test(month) || month > thisMonth()) no('Pick this month or an earlier one.')
  const flow = await docFlow('report') ?? no('The report workflow is missing. Run the database update (pnpm db:migrate).')
  const figures = await reportFigures(db, clientId, month)
  const [r] = await db.insert(seoReports).values({ clientId, month, workflowId: flow.id, workflowVersion: flow.version, figures, figuresAt: new Date(), createdBy: me.id, updatedBy: me.id })
    .onConflictDoNothing().returning()
  if (!r) no('That month’s report is already started.')
  await db.transaction((tx) => log(tx, 'report', r!, null, 'drafting', me, { note: 'Started' }))
  return r!
}

export async function refreshReport(me: Me, id: string) {
  if (!can(me, 'reports', 'edit')) no('Changing a report needs Monthly reports: Edit.')
  return db.transaction(async (tx) => {
    const r = await lockReport(tx, id)
    await workStep(r)
    await tx.update(seoReports).set({ figures: await reportFigures(db, r.clientId, r.month), figuresAt: new Date(), updatedAt: new Date(), updatedBy: me.id }).where(eq(seoReports.id, id))
    return r
  })
}

// the overview (commentary) and the notes under each section; only the known notes are kept, empty ones left out.
// Browsers send a text box's line breaks as \r\n: they're stored as \n.
const plainLines = (s: string) => s.replace(/\r\n?/g, '\n')
export async function saveReport(me: Me, id: string, commentary: string, notes: ReportNotes) {
  if (!can(me, 'reports', 'edit')) no('Changing a report needs Monthly reports: Edit.')
  const kept: ReportNotes = {}
  for (const k of REPORT_NOTES) { const t = plainLines(notes[k] ?? '').trim(); if (t) kept[k] = t.slice(0, 20000) }
  return db.transaction(async (tx) => {
    const r = await lockReport(tx, id)
    await workStep(r)
    await tx.update(seoReports).set({ commentary: plainLines(commentary).slice(0, 100000), notes: kept, updatedAt: new Date(), updatedBy: me.id }).where(eq(seoReports.id, id))
    return r
  })
}

export async function submitReport(me: Me, id: string) {
  if (!can(me, 'reports', 'edit')) no('Sending a report on needs Monthly reports: Edit.')
  return db.transaction(async (tx) => {
    const r = await lockReport(tx, id), flow = await workStep(r)
    if (!r.commentary.trim()) no('Write the overview first.')
    const to = submitTo(flow, r.status, false) ?? no('The report workflow is missing a step.')
    await tx.update(seoReports).set({ status: to.status, submittedBy: me.id, submittedAt: new Date(), updatedAt: new Date() }).where(eq(seoReports.id, id))
    await log(tx, 'report', r, r.status, to.status, me)
    return { to, report: r }
  })
}

// the team emailed the client the link (once it's in the portal)
export async function markReportSent(me: Me, id: string) {
  if (!can(me, 'reports', 'edit') && !can(me, 'approvals', 'edit')) no('Marking a report sent needs Monthly reports: Edit or Client approvals: Edit.')
  return db.transaction(async (tx) => {
    const r = await lockReport(tx, id)
    if (r.status !== 'published') no('The report isn’t in the portal yet.')
    if (r.sentAt) no('It’s already marked as sent.')
    await tx.update(seoReports).set({ sentAt: new Date(), sentBy: me.id }).where(eq(seoReports.id, id))
    await log(tx, 'report', r, r.status, r.status, me, { note: 'Marked as sent to the client' })
    return r
  })
}

// ── QA, for both: the step's people pass it on or send it back to the writer (a note is required to send it back)
export async function reviewDoc(me: Me, subject: Subject, id: string, stepKey: string, passed: boolean, ticked: string[], comment: string) {
  const why = comment.trim().slice(0, 5000)
  return db.transaction(async (tx) => {
    const row: Round | Report = subject === 'strategy' ? await lockRound(tx, id) : await lockReport(tx, id)
    const flow = await docFlow(subject, row), step = flow && stepOf(flow, row.status)
    if (!flow || !step || step.stepType !== 'review' || step.key !== stepKey) no(`This ${NAME[subject]} has moved on since you opened it.`)
    if (!can(me, 'qa', 'signoff') || !can(me, PAGE[subject], 'view')) no('Passing or sending back needs QA: Sign off. A super admin can change your access.')
    if (!ownsStep(me, step!, row.submittedBy)) no(step!.owner.rule === 'signoff_not_author' ? `You sent it to QA, so someone else does ${step!.label}.` : `${step!.label} is set to other people on Workflows.`)
    if (!passed && !why) no('Say what needs fixing before sending it back.')
    const list = step!.checklist ? (await tx.select().from(qaChecklists).where(and(eq(qaChecklists.kind, subject), eq(qaChecklists.stage, step!.key))))[0]?.items ?? [] : []
    const checklist = Object.fromEntries(list.map((_, n) => [String(n), ticked.includes(String(n))]))
    if (passed && list.some((_, n) => !ticked.includes(String(n)))) no('Tick every box on the checklist to pass it, or send it back with a note.')
    const to = follow(flow!, step!, passed ? 'pass' : 'fail', false) ?? no('The workflow is missing a step.')
    const now = new Date()
    if (subject === 'strategy') await tx.update(strategyRounds).set({ status: to.status, updatedAt: now }).where(eq(strategyRounds.id, id))
    else await tx.update(seoReports).set({ status: to.status, updatedAt: now, ...(to.status === 'published' ? { publishedAt: now } : {}) }).where(eq(seoReports.id, id))
    await log(tx, subject, row, row.status, to.status, me, { step: step!.key, passed, checklist: list.length ? checklist : undefined, note: why })
    // a strategy for a client with approval turned off is approved at its last check
    const planned = subject === 'strategy' && to.status === 'approved' ? await planApproved(tx, row.clientId) : 0
    return { row, step: step!, to, planned }
  })
}

// strategies and reports at these statuses (the QA queue), with what the queue shows and where each one opens
export async function docsAt(statuses: string[]) {
  const cols = { clientName: clients.name, clientSlug: clients.slug }, hidden = await hiddenIds()
  const [rounds, reports] = await Promise.all([
    db.select({ id: strategyRounds.id, status: strategyRounds.status, round: strategyRounds.round, submittedBy: strategyRounds.submittedBy, submittedAt: strategyRounds.submittedAt, workflowId: strategyRounds.workflowId, workflowVersion: strategyRounds.workflowVersion, ...cols })
      .from(strategyRounds).innerJoin(clients, eq(clients.id, strategyRounds.clientId)).where(and(inArray(strategyRounds.status, statuses), notHidden(strategyRounds.clientId, hidden))),
    db.select({ id: seoReports.id, status: seoReports.status, month: seoReports.month, submittedBy: seoReports.submittedBy, submittedAt: seoReports.submittedAt, workflowId: seoReports.workflowId, workflowVersion: seoReports.workflowVersion, ...cols })
      .from(seoReports).innerJoin(clients, eq(clients.id, seoReports.clientId)).where(and(inArray(seoReports.status, statuses), notHidden(seoReports.clientId, hidden))),
  ])
  return [
    ...rounds.map((r) => ({ ...r, subject: 'strategy' as const, name: r.round > 1 ? `Strategy, version ${r.round}` : 'Strategy', href: `/seo/clients/${r.clientSlug}/strategy` })),
    ...reports.map((r) => ({ ...r, subject: 'report' as const, name: `${monthLabel(r.month)} report`, href: `/seo/clients/${r.clientSlug}/reports/${mParam(r.month)}` })),
  ].sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0))
}
