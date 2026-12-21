import { notFound } from 'next/navigation'
import { portalContext } from '@/lib/portal'
import { shortDay } from '@/lib/format'
import { Suspense } from 'react'
import { Submit } from '@/components/Buttons'
import { sendAccess } from '@/actions/questionnaire'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { clientQuestionnaires } from '@/db/schema'
import { can } from '@/lib/perm'
import { Questionnaire, QuestionFields } from '@/components/Questionnaire'
import { OnboardingPages } from '@/components/OnboardingPages'
import { fieldsOf, sectionByKey } from '@/lib/questionnaire'
import { ACCESS_EMAIL } from '@/lib/onboarding'

// the client's onboarding: the questionnaire, then access
export async function OnboardingView({ slug }: { slug: string }) {
  const { me, client, onboarding: steps, locked } = await portalContext(slug)
  if (!steps.length && !locked) notFound()
  if (!steps.length) return (
    <div className="mb-5">
      <h1>Welcome{me.name ? `, ${me.name.split(/\s/)[0]}` : ''}!</h1>
      <p className="muted mt-2 text-base">We’re getting your onboarding ready. Your steps will show here soon, and your full dashboard opens once onboarding is complete.</p>
    </div>
  )
  // two pages: the questionnaire, then access (every other step of theirs, sent with one button)
  const qStep = steps.find((x) => x.kind === 'questionnaire')
  const q = await db.query.clientQuestionnaires.findFirst({ where: eq(clientQuestionnaires.clientId, client.id) })
  const edit = !me.agencyRole || can(me, 'onboarding', 'edit')
  const mine = steps.filter((x) => x.owner === 'client'), access = mine.filter((x) => x !== qStep)
  const left = mine.filter((x) => !x.doneAt && !x.clientDoneAt), first = (me.name || '').split(/\s/)[0]
  const answers = q?.answers ?? {}, accessSection = sectionByKey.get('access')!
  const accessPage = (
    <form action={sendAccess.bind(null, client.id)} className="grid items-start gap-4 lg:grid-cols-2">
      <section className="panel m-0">
        <h2>Give us access</h2>
        <p className="sm mb-3">Add <b className="text-ink">{ACCESS_EMAIL}</b> as a user on each one, then tick it. Our team checks each connection. Add a note if something’s missing or you need help.</p>
        <p className="mb-4 rounded-lg bg-amber-bg px-4 py-2.5 text-sm text-amber">Please never send passwords here.</p>
        <ul className="grid gap-3">{access.map((x) => (
          <li key={x.id} className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 rounded-lg p-4 ${x.doneAt ? 'bg-green-bg/40' : x.teamNote && !x.clientDoneAt ? 'bg-red-bg/40' : 'bg-[#1b1b1b]'}`}>
            {/* a checked connection stays ticked; until then the tick says "I've added you" */}
            <input type="checkbox" id={`done-${x.id}`} name={`done.${x.id}`} defaultChecked={!!(x.doneAt || x.clientDoneAt)} disabled={!edit || !!x.doneAt} className="mt-0.5 size-5 min-h-5 w-5 accent-orange" aria-describedby={`status-${x.id}`} />
            <div className="grid gap-1.5">
              <label htmlFor={`done-${x.id}`} className="cursor-pointer font-semibold">{x.title}</label>
              {x.details && <p className="sm m-0">{x.details}</p>}
              <p id={`status-${x.id}`} className={`m-0 text-[13px] ${x.doneAt ? 'text-green' : x.clientDoneAt ? 'text-blue' : x.teamNote ? 'text-red' : 'text-muted'}`}>
                {x.doneAt ? `Connected: our team checked it ${shortDay(x.doneAt)}`
                  : x.clientDoneAt ? `Sent ${shortDay(x.clientDoneAt)}. We’re checking the connection.`
                  : x.teamNote ? `This didn’t work: ${x.teamNote} Please fix it and tick it again.` : 'Tick it once you’ve added us.'}
              </p>
              <input name={`note.${x.id}`} maxLength={1000} defaultValue={x.answer ?? ''} disabled={!edit} placeholder="Note (optional)" aria-label={`Note: ${x.title}`} />
            </div>
          </li>))}</ul>
      </section>
      <section className="panel m-0">
        <h2>{accessSection.title}</h2>
        {accessSection.intro && <p className="sm mb-3">{accessSection.intro}</p>}
        <QuestionFields fields={fieldsOf(accessSection)} answers={answers} edit={edit} />
      </section>
      {edit && <div className="flex flex-wrap items-center gap-3 lg:col-span-2"><Submit className="btn btn-primary">Send to our team</Submit><span className="sm">You can come back and change this any time.</span></div>}
    </form>
  )
  return (
    <>
      <div className="mb-5">
        <h1>{left.length ? `Welcome${first ? `, ${first}` : ''}! Let’s get you set up` : locked ? 'Thanks, we have what we need' : 'Thanks, you’re all set'}</h1>
        <p className="muted mt-2 text-base">{left.length
          ? 'Two steps: tell us about your business, then give us access to your accounts. Your dashboard and deliverables open once onboarding is complete.'
          : locked ? 'We’re finishing our setup. Your full dashboard opens as soon as it’s done.' : 'Onboarding is complete. Your full dashboard is open.'}</p>
      </div>
      <Suspense>
        <OnboardingPages
          questionnaire={<Questionnaire clientId={client.id} answers={answers} website={q?.website ?? false} submittedAt={q?.submittedAt ?? null} updatedAt={q?.updatedAt} edit={edit} from="portal" skip={['access']} />}
          access={accessPage} />
      </Suspense>
    </>
  )
}
