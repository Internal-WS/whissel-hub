// Where a strategy or monthly report is on its workflow (src/lib/docflow.ts), and what the signed-in person can do at that
// step: send it on, pass or send back with the checklist, or record the client's answer. Team pages only. docEntries
// turns workflow_log rows into History entries (src/components/History.tsx).
import type { ReactNode } from 'react'
import type { workflowLog } from '@/db/schema'
import { follow, ownerText, ownsStep, stepByKey, stepOf, submitTo, type Flow } from '@/lib/flow'
import { can, type Me } from '@/lib/perm'
import { Submit } from './Buttons'
import { Stepper } from './seo'
import type { HistoryEntry } from './History'

export type LogRow = typeof workflowLog.$inferSelect
const SENT_BACK = ['qa_failed', 'changes_requested']

export function DocStatus(p: {
  me: Me; flow: Flow; status: string; writer: string | null; who: (id: string) => string; clientName: string; noun: string
  checklist: string[]; sentBack: LogRow | null; canWork: boolean
  submit?: () => Promise<void>; workNote?: ReactNode
  review?: (fd: FormData) => Promise<void>; decide?: (fd: FormData) => Promise<void>
  done?: ReactNode
}) {
  const { me, flow, status, writer, who } = p
  const step = stepOf(flow, status), label = (key: string | null) => (key === 'client' ? p.clientName : (key && stepByKey(flow, key)?.label) || 'QA')
  let box: ReactNode
  if (!step) box = <p className="sm">This {p.noun} isn’t on a workflow step ({status}). A super admin can check Workflows.</p>
  else if (step.stepType === 'work') {
    const to = submitTo(flow, status, false), back = SENT_BACK.includes(status) ? p.sentBack : null
    box = (
      <>
        {back && (
          <div className="mb-3 rounded-lg bg-red-bg px-3 py-2 text-sm">
            <b>{back.step === 'client' ? `${p.clientName} asked for changes` : `Sent back at ${label(back.step)}`}</b>{back.byName && <span className="text-muted"> · {back.byName}</span>}
            {back.note && <p className="mt-1 mb-0 whitespace-pre-line">{back.note}</p>}
          </div>
        )}
        {!p.canWork ? <p className="sm"><b className="text-ink">With the writer.</b> {to ? `Then it goes to ${label(to.step.key)}.` : ''}</p>
          : p.submit ? <form action={p.submit} className="flex flex-wrap items-center gap-3"><Submit>{to?.move.label || 'Send to QA'}</Submit>{p.workNote && <span className="sm">{p.workNote}</span>}</form>
          : p.workNote && <p className="sm">{p.workNote}</p>}
      </>
    )
  } else if (step.stepType === 'review') {
    const pass = follow(flow, step, 'pass', false), fail = follow(flow, step, 'fail', false)
    if (!p.review || !(can(me, 'qa', 'signoff') && ownsStep(me, step, writer))) {
      const why = me.id === writer && step.owner.rule === 'signoff_not_author' ? `You sent it to QA, so someone else does ${step.label}.`
        : `${ownerText(step, who, writer)} ${step.owner.rule === 'users' && step.owner.users?.length === 1 ? 'does' : 'can do'} this check.`
      box = <p className="sm"><b className="text-ink">Waiting for {step.label}.</b> {why}{pass && ` Then it goes to ${label(pass.step.key)}.`}</p>
    } else box = (
      <form action={p.review} className="grid max-w-[75ch] gap-3">
        <h2 className="m-0 text-orange-soft">{step.label}</h2>
        {p.checklist.length > 0 && <div className="grid gap-2">{p.checklist.map((x, n) => <label key={n} className="chk"><input type="checkbox" name="tick" value={n} />{x}</label>)}</div>}
        {step.checklist && !p.checklist.length && <p className="sm">No checklist for this step yet. A super admin can add one on Workflows.</p>}
        <label>Notes for the writer<textarea name="comment" rows={3} placeholder="Required if you send it back" /></label>
        <div className="flex flex-wrap gap-2">
          <Submit name="decision" value="pass">{pass?.move.label || 'Pass'}</Submit>
          <Submit name="decision" value="fail" className="btn btn-danger">{fail?.move.label || 'Send back to the writer'}</Submit>
        </div>
      </form>
    )
  } else if (step.stepType === 'client') box = (
    <>
      <p className="sm"><b className="text-ink">With {p.clientName}.</b> They approve it in their portal or ask for changes there.</p>
      {p.decide && can(me, 'approvals', 'edit') && (
        <details className="mt-2"><summary className="sm cursor-pointer">They replied another way? Record their answer</summary>
          <form action={p.decide} className="mt-2 grid max-w-[75ch] gap-2">
            <label>What they said<textarea name="comment" rows={2} placeholder="Required if they asked for changes" /></label>
            <div className="flex flex-wrap gap-2"><Submit name="decision" value="approved">They approved it</Submit><Submit name="decision" value="changes_requested" className="btn">They asked for changes</Submit></div>
          </form>
        </details>
      )}
    </>
  )
  else box = p.done
  return (
    <section className="panel mb-6" aria-label="Status">
      <Stepper steps={flow.steps.map((s) => [s.key, s.label] as const)} current={step?.key} back={SENT_BACK.includes(status)} />
      <div className="mt-4">{box}</div>
    </section>
  )
}

// "Writing", "Sent back", "QA1", "With the client", "Locked", "In the portal": where a strategy or report is now
export const stageLabel = (flow: Flow | null, status: string) => {
  if (status === 'qa_failed') return 'Sent back'
  if (status === 'changes_requested') return 'Client asked for changes'
  const st = flow && stepOf(flow, status)
  return !st ? status : st.stepType === 'client' ? 'With the client' : st.label
}

// the last time it was sent back (by QA or the client): shown to the writer until they send it on again
export const lastSentBack = (rows: LogRow[]) => [...rows].sort((a, b) => a.id - b.id).filter((r) => r.passed === false).at(-1) ?? null

// workflow_log rows as History entries: sent on, passed, sent back, the client's answer, started, sent to the client
export function docEntries(rows: LogRow[], flow: Flow | null, clientName: string): HistoryEntry[] {
  const label = (key: string | null) => (key && flow && (stepByKey(flow, key)?.label ?? key)) || 'QA'
  const at = (status: string) => (flow && stepOf(flow, status)) || null
  return rows.map((r) => {
    const e = { at: r.createdAt, who: r.byName, detail: r.note }
    if (r.step === 'client') return { ...e, text: r.passed ? `Approved by ${clientName}` : `${clientName} asked for changes`, tone: r.passed ? 'good' : 'bad' } as HistoryEntry
    if (r.step) return { ...e, text: r.passed ? `Passed ${label(r.step)}` : `Sent back at ${label(r.step)}`, tone: r.passed ? 'good' : 'bad' } as HistoryEntry
    if (!r.fromStatus || r.fromStatus === r.toStatus) return { ...e, text: r.note || 'Started', detail: null, tone: 'note' } as HistoryEntry
    const to = at(r.toStatus)
    return { ...e, text: to?.stepType === 'client' ? `Sent to ${clientName}` : `Sent to ${to?.label ?? r.toStatus}`, detail: null } as HistoryEntry
  })
}
