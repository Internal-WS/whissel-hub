import { onboardingSteps, users } from '@/db/schema'
import { shortDay } from '@/lib/format'
import { AutoSubmit, Submit } from './Buttons'
import { updateStep } from '@/app/agency/clients/actions'

type Step = typeof onboardingSteps.$inferSelect
type Person = Pick<typeof users.$inferSelect, 'id' | 'name' | 'email'>

// one onboarding step with its tick box, who, due date and remove; each control saves on its own.
// readOnly (Client onboarding: View) shows the same without anything to change.
export function StepRow({ step, team, from, overdue, readOnly }: { step: Step; team: Person[]; from: 'client' | 'all'; overdue?: boolean; readOnly?: boolean }) {
  const act = updateStep.bind(null, step.id)
  // a client's access step: they tick it when they've added us; we tick it once we've checked the connection
  const access = step.owner === 'client' && step.kind !== 'questionnaire', toCheck = access && !!step.clientDoneAt && !step.doneAt
  const tickLabel = `${access ? 'Connection checked' : 'Done'}: ${step.title}`
  const hidden = (field: string) => <><input type="hidden" name="field" value={field} /><input type="hidden" name="from" value={from} /></>
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border border-line p-3 md:grid-cols-[auto_minmax(0,1fr)_auto]">
      {readOnly ? <input type="checkbox" checked={!!step.doneAt} disabled aria-label={tickLabel} className="size-5.5 self-center" />
        : <form action={act} className="flex self-center">{hidden('done')}<AutoSubmit><input type="checkbox" name="done" defaultChecked={!!step.doneAt} aria-label={tickLabel} className="size-5.5" /></AutoSubmit></form>}
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <b className={step.doneAt ? 'text-muted line-through' : ''}>{step.title}</b>
          <span className={`pill ${step.owner === 'client' ? 'pill-blue' : ''}`}>{step.owner === 'client' ? 'Client' : 'Team'}</span>
          {step.doneAt ? <span className="sm">{access ? 'Connection checked' : 'Done'} {shortDay(step.doneAt)}</span> : toCheck ? <span className="pill pill-amber">Check the connection</span> : overdue ? <span className="pill pill-red">Overdue · {shortDay(step.due)}</span> : null}
        </div>
        {step.details && <p className="sm m-0">{step.details}</p>}
        {step.answer ? (
          <div className="mt-1 rounded-lg bg-blue-bg/60 px-3 py-2 text-sm"><span className="text-xs text-muted">Client sent {shortDay(step.answeredAt)}</span><p className="m-0 whitespace-pre-wrap break-words">{step.answer}</p></div>
        ) : null}
        {toCheck ? <p className="m-0 text-[13px] text-amber">The client says they gave access {shortDay(step.clientDoneAt)}. Check it works, then tick it.</p>
          : step.teamNote && !step.doneAt ? <p className="m-0 text-[13px] text-red">Sent back: {step.teamNote}</p>
          : step.owner === 'client' && !step.doneAt ? <p className="m-0 text-[13px] text-amber">Waiting on the client</p> : null}
        {toCheck && !readOnly && (
          <details className="mt-1"><summary className="cursor-pointer text-sm text-orange-soft">Not connected?</summary>
            <form action={act} className="mt-2 flex flex-wrap gap-2">{hidden('sendback')}
              <input name="note" required maxLength={1000} placeholder="What didn’t work (the client sees this)" aria-label="What didn’t work" className="min-w-60 flex-1" />
              <Submit className="btn btn-sm">Send back to the client</Submit>
            </form>
          </details>
        )}
      </div>
      {readOnly ? (
        <div className="col-start-2 flex flex-wrap items-center gap-2 text-sm text-muted md:col-start-3">
          {step.owner === 'team' && <span>{(() => { const p = team.find((x) => x.id === step.assigneeId); return p ? p.name || p.email : 'Nobody' })()}</span>}
          {step.due && <span>Due {shortDay(step.due)}</span>}
        </div>
      ) : <div className="col-start-2 flex flex-wrap items-center gap-1.5 md:col-start-3">
        {step.owner === 'team' && (
          <form action={act}>{hidden('assignee')}<AutoSubmit><select name="assignee" defaultValue={step.assigneeId ?? ''} aria-label="Who" className="w-auto min-h-9 text-sm"><option value="">Nobody</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}</select></AutoSubmit></form>
        )}
        <form action={act}>{hidden('due')}<AutoSubmit><input type="date" name="due" defaultValue={step.due ?? ''} aria-label="Due date" className="w-auto min-h-9 text-sm" /></AutoSubmit></form>
        <form action={act}>{hidden('remove')}<Submit className="btn btn-ghost btn-sm" confirm={`Remove “${step.title}”?`}>✕<span className="sr-only">Remove</span></Submit></form>
      </div>}
    </li>
  )
}
