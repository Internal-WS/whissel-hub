import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { qaChecklists, seoReports, users, workflowLog } from '@/db/schema'
import { requirePage, can } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { monthLabel, personName, thisMonth, when } from '@/lib/seo'
import { docFlow } from '@/lib/docflow'
import { stepOf, submitTo } from '@/lib/flow'
import { DocStatus, docEntries, lastSentBack } from '@/components/DocFlow'
import { History } from '@/components/History'
import { ReportView } from '@/components/ReportView'
import { Submit } from '@/components/Buttons'
import { markReportSentAction, refreshReportAction, reviewReportAction, saveReportAction, startReportAction } from '@/actions/docs'

// one month's SEO report for a client. Monthly reports: View reads it; Edit writes the overview and the notes under each
// section (in the report itself, while it's with the writer) and sends it to QA.
// QA1 → QA2 → Final QA check it (src/lib/docflow.ts), then it's in the client's portal and someone emails them the link.
export default async function Report({ params }: { params: Promise<{ slug: string; month: string }> }) {
  const me = await requirePage('reports'), w = can(me, 'reports', 'edit')
  const { slug, month: m } = await params
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) notFound()
  const client = await seoClient(slug), month = `${m}-01`, base = `/seo/clients/${slug}/reports`
  const [r] = await db.select().from(seoReports).where(and(eq(seoReports.clientId, client.id), eq(seoReports.month, month)))
  if (!r) return (
    <div className="panel py-12 text-center">
      <p className="mb-4 text-muted">No {monthLabel(month)} report for {client.name} yet.</p>
      {w && month <= thisMonth() && <form action={startReportAction.bind(null, client.id)}><input type="hidden" name="month" value={m} /><Submit>Start the {monthLabel(month)} report</Submit></form>}
    </div>
  )
  const [flow, log, people] = await Promise.all([
    docFlow('report', r),
    db.select().from(workflowLog).where(and(eq(workflowLog.subject, 'report'), eq(workflowLog.subjectId, r.id))).orderBy(asc(workflowLog.id)),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users),
  ])
  const step = flow && stepOf(flow, r.status), we = w && step?.stepType === 'work'
  const list = step?.stepType === 'review' ? await db.select().from(qaChecklists).where(and(eq(qaChecklists.kind, 'report'), eq(qaChecklists.stage, step.key))) : []
  const who = (id: string) => personName(people.find((p) => p.id === id)) || 'Someone'
  const to = flow && submitTo(flow, r.status, false), sendLabel = to ? `Save and ${to.move.label.replace(/^./, (c) => c.toLowerCase())}` : 'Save and send to QA'
  const mayMark = can(me, 'reports', 'edit') || can(me, 'approvals', 'edit')
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0">{monthLabel(month)} report</h2>
        <Link href={base} className="btn btn-sm">All reports</Link>
      </div>
      {flow ? (
        <DocStatus me={me} flow={flow} status={r.status} writer={r.submittedBy} who={who} clientName={client.name} noun="report"
          checklist={list[0]?.items ?? []} sentBack={lastSentBack(log)} canWork={w}
          workNote={we ? `Write the overview and the notes in the report below, then press ${sendLabel}. The numbers stay as they are while it’s in QA.` : undefined}
          review={step ? reviewReportAction.bind(null, r.id, step.key) : undefined}
          done={(
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="sm m-0"><b className="text-ink">In {client.name}’s portal</b>{r.publishedAt ? ` since ${when(r.publishedAt)}` : ''}. {r.sentAt ? `Marked as sent ${when(r.sentAt)}${r.sentBy ? ` by ${who(r.sentBy)}` : ''}.` : 'Email them the link, then mark it as sent.'}</p>
              <div className="flex flex-wrap gap-2">
                <Link href={`/portal/${slug}/reports/${m}`} className="btn btn-sm">Open in the portal</Link>
                {!r.sentAt && mayMark && <form action={markReportSentAction.bind(null, r.id)}><Submit className="btn btn-sm btn-primary">Mark as sent</Submit></form>}
              </div>
            </div>
          )} />
      ) : <p className="panel mb-6 sm">The report workflow is missing. Run the database update (pnpm db:migrate).</p>}
      {we ? (
        <>
          <form action={refreshReportAction.bind(null, r.id)} className="panel mb-4 flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="sm">Numbers saved {when(r.figuresAt)} from the nightly pull. Save your writing first: updating reloads the page.</span>
            <Submit className="btn btn-sm" confirm="Update the numbers from the latest nightly data? Check that what you wrote still matches them.">Update the numbers</Submit>
          </form>
          <form action={saveReportAction.bind(null, r.id)} className="grid gap-4">
            <ReportView figures={r.figures} commentary={r.commentary} notes={r.notes} month={month} client={client.name} edit />
            <section className="panel sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
              <span className="sm">Markdown in every box: ## for headings, - for lists, **bold**. {client.name} reads it with the numbers.</span>
              <div className="flex flex-wrap gap-2"><Submit name="then" value="save" className="btn">Save</Submit><Submit name="then" value="submit">{sendLabel}</Submit></div>
            </section>
          </form>
        </>
      ) : <ReportView figures={r.figures} commentary={r.commentary} notes={r.notes} month={month} client={client.name} />}
      <History entries={docEntries(log, flow, client.name)} />
    </>
  )
}
