// Workflows stored as data (docs/SEO-SOP-SPEC.md section 6; tables in src/db/schema.ts): reading them and finding the way
// through one. Plain module (no server-only), so the hub, scripts and the nightly jobs can all use it. Status changes still
// happen only in src/lib/workflow.ts; this file just answers "where does it go from here, and who does that step".
import { asc } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { workflows, workflowVersions, workflowSteps, workflowTransitions, type StepOwner } from '../db/schema'

type Db = Pick<PostgresJsDatabase<typeof schema>, 'select'>
export type Step = typeof workflowSteps.$inferSelect
export type Move = typeof workflowTransitions.$inferSelect
// one version of one workflow, with its steps in order and the moves between them
export type Flow = {
  id: string; key: string; name: string; description: string | null; kinds: string[]
  version: number; versionId: string; live: boolean; steps: Step[]; moves: Move[]
}

// every version of every workflow (a handful of small tables)
export async function loadFlows(db: Db): Promise<Flow[]> {
  const [ws, vs, ss, ts] = await Promise.all([
    db.select().from(workflows).orderBy(asc(workflows.position)),
    db.select().from(workflowVersions),
    db.select().from(workflowSteps).orderBy(asc(workflowSteps.position)),
    db.select().from(workflowTransitions),
  ])
  return ws.flatMap((w) => vs.filter((v) => v.workflowId === w.id).sort((a, b) => a.version - b.version).map((v) => ({
    id: w.id, key: w.key, name: w.name, description: w.description, kinds: w.kinds, version: v.version, versionId: v.id,
    live: v.version === w.liveVersion, steps: ss.filter((s) => s.versionId === v.id), moves: ts.filter((t) => t.versionId === v.id),
  })))
}

// the version a deliverable is on (null: no workflow, as marketing deliverables for now)
export const flowOf = (flows: Flow[], it: { workflowId: string | null; workflowVersion: number | null }) =>
  flows.find((f) => f.id === it.workflowId && f.version === it.workflowVersion) ?? null
export const liveFlows = (flows: Flow[]) => flows.filter((f) => f.live)
// the workflows someone can choose for a new deliverable of this type: the one it starts on, plus refresh for pages
export const flowChoices = (flows: Flow[], kind: string) => {
  const live = liveFlows(flows), own = live.find((f) => f.kinds.includes(kind))
  return own ? [own, ...live.filter((f) => f.key === 'refresh' && own.key === 'content')] : []
}

// the step a status belongs to, on this version
export const stepOf = (flow: Flow, status: string) => flow.steps.find((s) => s.statuses.includes(status)) ?? null
export const stepByKey = (flow: Flow, key: string) => flow.steps.find((s) => s.key === key) ?? null
// statuses that mean "still being written", on any workflow
export const workStatuses = (flows: Flow[]) => new Set(flows.flatMap((f) => f.steps.filter((s) => s.stepType === 'work').flatMap((s) => s.statuses)))

export type Landing = { step: Step; status: string; move: Move; skipped: boolean }
// where a move of this kind from a step leads, and the status it lands with. An optional step (the client's approval) is
// passed over for clients who don't approve this work.
export function follow(flow: Flow, from: Step, kind: string, skipOptional: boolean): Landing | null {
  let move = flow.moves.find((m) => m.fromStep === from.id && m.kind === kind)
  if (!move) return null
  let to = flow.steps.find((s) => s.id === move!.toStep), skipped = false
  for (let n = 0; to && to.optional && skipOptional && n < flow.steps.length; n++) {
    const next = flow.moves.find((m) => m.fromStep === to!.id && m.kind === 'pass')
    if (!next) break
    move = next; to = flow.steps.find((s) => s.id === next.toStep); skipped = true
  }
  return to ? { step: to, status: move.status ?? to.statuses[0], move, skipped } : null
}

// the writer sending it on (from Planned or Writing, or after being sent back): to QA, or, after the client asked for
// changes, straight back to the client when the workflow says so (not when that step is skipped now)
export function submitTo(flow: Flow, status: string, skipOptional: boolean): Landing | null {
  let from = stepOf(flow, status)
  if (!from || from.stepType !== 'work') return null
  // Planned → Writing are both the writer's: go from the last of them
  for (let n = 0; n < flow.steps.length; n++) {
    const next = follow(flow, from, 'pass', skipOptional)
    if (!next || next.step.stepType !== 'work') break
    from = next.step
  }
  if (status === 'changes_requested') {
    const back = follow(flow, from, 'client_changes', false)
    if (back && !(back.step.optional && skipOptional)) return back
  }
  return follow(flow, from, 'pass', skipOptional)
}

// who wrote it, for "anyone with QA sign-off except the writer": whoever last sent it on from a writing status
export function writerOf(log: { fromStatus: string | null; toStatus: string; byUser: string | null; undone: boolean }[], work: Set<string>) {
  const sent = log.filter((e) => !e.undone && e.fromStatus && work.has(e.fromStatus) && !work.has(e.toStatus)).at(-1)
  return sent?.byUser ?? null
}

type Person = { id: string }
// may this person act at this step (besides their page access, which the caller checks)?
export function ownsStep(me: Person, step: Step, writer: string | null) {
  const o: StepOwner = step.owner
  if (o.rule === 'users') return !!o.users?.includes(me.id)
  if (o.rule === 'signoff_not_author') return me.id !== writer
  return true
}

export const OWNER_RULE: Record<StepOwner['rule'], string> = {
  editors: 'The writer (anyone who can edit it)', signoff_not_author: 'Anyone with QA sign-off except the writer', users: 'Named people',
  client: 'The client (or the team, recording their answer)', publishers: 'Publishing',
}
// "Mark", "Mark or Jaden", "anyone with QA sign-off except Alex"
export function ownerText(step: Step, name: (id: string) => string, writer?: string | null) {
  const o = step.owner
  if (o.rule === 'users') return o.users?.length ? o.users.map(name).join(' or ') : 'Nobody yet'
  if (o.rule === 'signoff_not_author') return writer ? `Anyone with QA sign-off except ${name(writer)}` : 'Anyone with QA sign-off except the writer'
  return OWNER_RULE[o.rule]
}
