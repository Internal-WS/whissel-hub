// The onboarding questionnaire as forms, one per section (each saves on its own). Used on the client's portal
// onboarding page and on the team's Questionnaire page. Questions: src/lib/questionnaire.ts; actions: src/actions/questionnaire.ts.
import { Suspense } from 'react'
import { ACCESS_CHOICES, CONTACT_SLOTS, fieldsOf, progress, sectionsFor, type Answers, type QField } from '@/lib/questionnaire'
import { saveQuestionnaire, submitQuestionnaire } from '@/actions/questionnaire'
import { shortDay } from '@/lib/format'
import { Submit } from './Buttons'
import { OpenFromHash } from './OpenFromHash'

type Props = { clientId: string; answers: Answers; website: boolean; submittedAt: Date | null; updatedAt?: Date | null; edit: boolean; from: 'portal' | 'team'; skip?: string[] }

function Field({ f, value, edit }: { f: QField; value: string; edit: boolean }) {
  if (f.kind === 'access') return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line py-2 last:border-0">
      <b className="min-w-52 flex-1 text-sm">{f.label}</b>
      {edit ? (
        <span className="flex flex-wrap gap-3" role="radiogroup" aria-label={f.label}>
          {ACCESS_CHOICES.map(([k, l]) => <label key={k} className="flex items-center gap-1.5 text-sm font-normal"><input type="radio" name={f.key} value={k} defaultChecked={value === k} className="w-4 min-h-4 accent-orange" />{l}</label>)}
        </span>
      ) : <span className={`text-sm ${value ? '' : 'text-muted'}`}>{ACCESS_CHOICES.find(([k]) => k === value)?.[1] ?? 'No answer'}</span>}
    </div>
  )
  if (!edit) return (
    <div className="grid gap-1">
      <b className="text-sm">{f.label}</b>
      <p className={`whitespace-pre-line text-sm ${value ? '' : 'text-muted'}`}>{value || 'No answer'}</p>
    </div>
  )
  return (
    <label>
      {f.label}
      {f.hint && <span className="sm font-normal">{f.hint}</span>}
      {f.kind === 'short'
        ? <input name={f.key} defaultValue={value} maxLength={300} />
        : <textarea name={f.key} defaultValue={value} maxLength={5000} rows={value.length > 300 ? 6 : 3} />}
    </label>
  )
}

// a plain list of fields (the portal's Access page puts the access questions in its own form)
export function QuestionFields({ fields, answers, edit }: { fields: QField[]; answers: Answers; edit: boolean }) {
  return <div className="grid">{fields.map((f) => <div key={f.key} className={f.kind === 'access' ? '' : 'mt-3'}><Field f={f} value={answers[f.key] ?? ''} edit={edit} /></div>)}</div>
}

export function Questionnaire({ clientId, answers, website, submittedAt, updatedAt, edit, from, skip = [] }: Props) {
  const sections = sectionsFor(website).filter((s) => !skip.includes(s.key)), all = progress(answers, sections)
  // while filling it in, one part is open at a time: the first one not finished (Save and continue opens the next)
  const first = (sections.find((s) => { const p = progress(answers, [s]); return p.done < p.total }) ?? sections[0])?.key
  return (
    <div className="grid gap-3">
      <Suspense><OpenFromHash prefix="q-" stamp={updatedAt?.toISOString()} first={edit ? first : undefined} /></Suspense>
      {sections.map((s, i) => {
        const p = progress(answers, [s]), nextKey = sections[i + 1]?.key
        const groups = s.groups.filter((g) => {
          // contacts 2 and 3 show only once used, or behind "Add another contact"
          const n = Number(g.fields[0]?.key.match(/^contact(\d)\./)?.[1] ?? 0)
          return n < 2 || g.fields.some((f) => answers[f.key])
        })
        const used = groups.filter((g) => /^contact\d\./.test(g.fields[0]?.key ?? '')).length
        const more = s.groups.find((g) => g.fields[0]?.key === `contact${used + 1}.name`)
        const body = (
          <>
            {s.intro && <p className="sm mb-3">{s.intro}</p>}
            {groups.map((g, gi) => (
              <fieldset key={gi} className="mb-4 grid gap-3 border-0 p-0 last:mb-0">
                {g.title && <legend className="mb-1 font-display text-lg tracking-wide text-ink">{g.title}</legend>}
                {g.intro && <p className="sm -mt-2">{g.intro}</p>}
                <div className={g.fields[0]?.kind === 'access' ? 'grid' : `grid gap-3 ${g.fields.every((f) => f.kind === 'short') ? 'sm:grid-cols-2' : ''}`}>
                  {g.fields.map((f) => <Field key={f.key} f={f} value={answers[f.key] ?? ''} edit={edit} />)}
                </div>
              </fieldset>
            ))}
            {edit && more && used < CONTACT_SLOTS && (
              <details className="mb-4">
                <summary className="cursor-pointer text-sm text-orange-soft">Add another contact</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">{fieldsOf({ ...s, groups: [more] }).map((f) => <Field key={f.key} f={f} value="" edit />)}</div>
              </details>
            )}
          </>
        )
        return (
          <details key={s.key} id={`q-${s.key}`} className="panel group scroll-mt-24" open={!edit || s.key === first || undefined}>
            <summary className="flex cursor-pointer list-none items-center gap-3">
              <span className={`grid size-6 flex-none place-items-center rounded-full border-2 text-xs ${p.done === p.total ? 'border-green bg-green text-black' : p.done ? 'border-orange' : 'border-line'}`}>{p.done === p.total ? '✓' : ''}</span>
              <h2 className="m-0 flex-1">{i + 1}. {s.title}</h2>
              <span className="sm">{p.done} of {p.total} answered</span>
              <span className="text-muted transition-transform group-open:rotate-180" aria-hidden>▾</span>
            </summary>
            <div className="mt-4">
              {edit ? (
                <form action={saveQuestionnaire.bind(null, clientId, s.key)}>
                  <input type="hidden" name="from" value={from} />
                  {body}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                    {nextKey && <Submit name="next" value={nextKey} className="btn btn-primary btn-sm">Save and continue</Submit>}
                    <Submit className={`btn btn-sm ${nextKey ? '' : 'btn-primary'}`}>Save</Submit>
                  </div>
                </form>
              ) : body}
            </div>
          </details>
        )
      })}
      <section className="panel flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <b>{all.done} of {all.total} questions answered</b>
          <div className="progress mt-2 max-w-80"><i style={{ width: `${Math.round((all.done / (all.total || 1)) * 100)}%` }} /></div>
          <p className="sm mt-2">{submittedAt
            ? `Sent ${shortDay(submittedAt)}. ${from === 'portal' ? 'You can still change your answers; we’ll see the changes.' : 'Changes after that are saved as they’re made.'}`
            : from === 'portal' ? 'Leave anything you’re not sure about blank. We’ll go over it on your onboarding call. Save each part as you go, then send it to us. Access comes next.' : 'Not sent yet.'}</p>
        </div>
        {edit && !submittedAt && (
          <form action={submitQuestionnaire.bind(null, clientId)}>
            <input type="hidden" name="from" value={from} />
            <Submit className="btn btn-primary" confirm={all.done < all.total ? `${all.total - all.done} questions are still blank. Send it anyway? Unsaved changes in an open part are lost, so save first.` : 'Send your answers to our team? Save any open part first.'}>
              {from === 'portal' ? 'Send to our team' : 'Mark as sent'}
            </Submit>
          </form>
        )}
      </section>
    </div>
  )
}
