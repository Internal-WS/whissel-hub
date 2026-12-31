import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, eq, isNotNull } from 'drizzle-orm'
import { db } from '@/db'
import { clientQuestionnaires, onboardingSteps, pipelineDeals, users } from '@/db/schema'
import { requireClientAccess, requirePage, can, requireAgencyHub } from '@/lib/perm'
import { shortDay, today } from '@/lib/format'
import { ONBOARD_TEMPLATE } from '@/lib/onboarding'
import { progress, sectionsFor } from '@/lib/questionnaire'
import { Stat } from '@/components/Stat'
import { Submit } from '@/components/Buttons'
import { StepRow } from '@/components/StepRow'
import { AddStep } from '@/components/AddStep'
import { startOnboarding, finishOnboarding } from '../../actions'

export default async function ClientOnboarding({ params }: { params: Promise<{ slug: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('onboarding'), edit = can(me, 'onboarding', 'edit')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const deal = await db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.clientId, client.id) })
  if (deal?.stage !== 'onboarding') notFound()
  const [steps, team] = await Promise.all([
    db.select().from(onboardingSteps).where(eq(onboardingSteps.clientId, client.id)).orderBy(asc(onboardingSteps.sort), asc(onboardingSteps.createdAt)),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(isNotNull(users.agencyRole)),
  ])
  if (!steps.length) {
    const n = ONBOARD_TEMPLATE.length
    return (
      <div className="grid gap-4">
        <section className="panel">
          <h2>Onboarding checklist</h2>
          <p className="sm">Start from the standard SEO onboarding checklist ({n} steps), then add, remove or assign steps. Steps for the client show in their portal.</p>
          {edit ? <form action={startOnboarding.bind(null, client.id)} className="mt-3"><Submit>Start from the template</Submit></form> : <p className="sm mt-3">Someone with Client onboarding: Edit starts it.</p>}
        </section>
        {edit && <AddStep clientId={client.id} sections={[]} />}
      </div>
    )
  }
  const qStep = steps.find((s) => s.kind === 'questionnaire')
  const q = qStep ? await db.query.clientQuestionnaires.findFirst({ where: eq(clientQuestionnaires.clientId, client.id) }) : undefined
  const qp = progress(q?.answers ?? {}, sectionsFor(q?.website ?? false))
  const t = today(), done = steps.filter((s) => s.doneAt).length
  const mine = steps.filter((s) => s.owner === 'client'), ours = steps.filter((s) => s.owner === 'team')
  // access the client says they've given still counts as ours until we've checked the connection
  const toCheck = mine.filter((s) => s.kind !== 'questionnaire' && s.clientDoneAt && !s.doneAt).length
  const waiting = mine.filter((s) => !s.doneAt && !s.clientDoneAt).length
  const sections = [...new Set(steps.map((s) => s.section))]
  return (
    <div className="grid gap-4">
      <div className="stats mb-0 grid-cols-1 sm:grid-cols-3">
        <Stat label="Onboarding" value={`${done}/${steps.length}`} note={<span className="progress mt-1 block"><i style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></span>} />
        <Stat label="Waiting on the client" value={waiting} note={done < steps.length ? 'Their portal shows only onboarding until every step is done' : 'All steps done: their portal is open'} />
        <Stat label="Our steps left" value={ours.filter((s) => !s.doneAt).length + toCheck} note={toCheck ? `Including ${toCheck} connection${toCheck === 1 ? '' : 's'} to check` : deal.signedOn ? `Signed ${shortDay(deal.signedOn)}` : ''} />
      </div>
      {qStep && (
        <section className="panel flex flex-wrap items-center gap-3">
          <b>Questionnaire</b>
          <span className="sm">{qp.done} of {qp.total} answered{q?.submittedAt ? `, sent ${shortDay(q.submittedAt)}` : ', not sent yet'}</span>
          <Link href={`/agency/clients/${slug}/questionnaire`} className="btn btn-sm ml-auto">Open the answers</Link>
        </section>
      )}
      {edit && done === steps.length && (
        <section className="panel flex flex-wrap items-center gap-3 border-green">
          <b>Everything’s done.</b><span className="sm">Mark {client.name} as active to close onboarding.</span>
          <form action={finishOnboarding.bind(null, deal.id, slug)} className="ml-auto"><Submit className="btn btn-primary btn-sm">Mark active</Submit></form>
        </section>
      )}
      {sections.map((sec) => { const list = steps.filter((s) => s.section === sec)
        return (
          <section key={sec} className="panel">
            <div className="mb-3 flex items-center justify-between"><h2 className="m-0">{sec}</h2><span className="sm">{list.filter((s) => s.doneAt).length} of {list.length}</span></div>
            <ul className="m-0 grid list-none gap-2 p-0">{list.map((s) => <StepRow key={s.id} step={s} team={team} from="client" overdue={!s.doneAt && !!s.due && s.due < t} readOnly={!edit} />)}</ul>
          </section>
        ) })}
      {edit && <AddStep clientId={client.id} sections={sections} />}
    </div>
  )
}
