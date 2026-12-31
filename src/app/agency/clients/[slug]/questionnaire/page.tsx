import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clientQuestionnaires, onboardingSteps, users } from '@/db/schema'
import { requireClientAccess, requirePage, can, requireAgencyHub } from '@/lib/perm'
import { shortDay } from '@/lib/format'
import { progress, questionnaireMarkdown, sectionsFor } from '@/lib/questionnaire'
import { setQuestionnaireWebsite } from '@/actions/questionnaire'
import { Questionnaire } from '@/components/Questionnaire'
import { CopyText } from '@/components/CopyText'
import { AutoSubmit } from '@/components/Buttons'

// the client's onboarding questionnaire: what they answered, and the team filling it in (e.g. on the onboarding call)
export default async function ClientQuestionnaire({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ edit?: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('onboarding')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const canEdit = can(me, 'onboarding', 'edit'), editing = canEdit && (await searchParams).edit === '1'
  const [q, step] = await Promise.all([
    db.query.clientQuestionnaires.findFirst({ where: eq(clientQuestionnaires.clientId, client.id) }),
    db.query.onboardingSteps.findFirst({ where: and(eq(onboardingSteps.clientId, client.id), eq(onboardingSteps.kind, 'questionnaire')), columns: { doneAt: true } }),
  ])
  const answers = q?.answers ?? {}, website = q?.website ?? false
  const p = progress(answers, sectionsFor(website))
  const who = q?.updatedBy ? await db.query.users.findFirst({ where: eq(users.id, q.updatedBy), columns: { name: true, username: true } }) : undefined
  const base = `/agency/clients/${slug}/questionnaire`
  return (
    <div className="grid gap-4">
      <section className="panel flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex-1">
          <h2 className="m-0">Onboarding questionnaire</h2>
          <p className="sm mt-1">
            {p.done} of {p.total} answered. {q?.submittedAt ? `Sent ${shortDay(q.submittedAt)}.` : 'Not sent yet.'}
            {q?.updatedAt && p.done > 0 ? ` Last change ${shortDay(q.updatedAt)}${who ? ` by ${who.name || who.username}` : ''}.` : ''}
            {!step && ' The client answers it on their portal’s onboarding page when their onboarding includes the questionnaire step.'}
          </p>
        </div>
        {canEdit && (
          <form action={setQuestionnaireWebsite.bind(null, client.id)}>
            <AutoSubmit><label className="flex items-center gap-2 font-normal"><input type="checkbox" name="website" defaultChecked={website} />Include the website questions</label></AutoSubmit>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          {p.done > 0 && <CopyText text={questionnaireMarkdown(client.name, answers, website)} label="Copy as Markdown" />}
          {canEdit && (editing ? <Link href={base} className="btn btn-sm btn-primary">Done editing</Link> : <Link href={`${base}?edit=1`} className="btn btn-sm">Fill in or change answers</Link>)}
        </div>
      </section>
      {p.done === 0 && !editing
        ? <section className="panel"><p className="sm">No answers yet.{canEdit ? ' Use “Fill in or change answers” to fill it in with the client, for example on the onboarding call.' : ''}</p></section>
        : <Questionnaire clientId={client.id} answers={answers} website={website} submittedAt={q?.submittedAt ?? null} updatedAt={q?.updatedAt} edit={editing} from="team" />}
    </div>
  )
}
