import Link from 'next/link'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { seoReports } from '@/db/schema'
import { requirePage, can } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { STATUS_PILL, addMonths, mParam, monthLabel, thisMonth, when } from '@/lib/seo'
import { flows } from '@/lib/workflow'
import { flowOf } from '@/lib/flow'
import { stageLabel } from '@/components/DocFlow'
import { Submit } from '@/components/Buttons'
import { startReportAction } from '@/actions/docs'

// a client's monthly SEO reports, newest first, and starting a month's report (Monthly reports: Edit)
export default async function Reports({ params }: { params: Promise<{ slug: string }> }) {
  const me = await requirePage('reports'), w = can(me, 'reports', 'edit')
  const { slug } = await params
  const client = await seoClient(slug), base = `/seo/clients/${slug}/reports`
  const [rows, fl] = await Promise.all([db.select().from(seoReports).where(eq(seoReports.clientId, client.id)).orderBy(desc(seoReports.month)), flows()])
  const started = new Set(rows.map((r) => r.month))
  // this month and the 11 before it that don't have a report yet; last month first, as reports cover a finished month
  const choices = Array.from({ length: 12 }, (_, n) => addMonths(thisMonth(), -n)).filter((x) => !started.has(x))
  const pick = choices.includes(addMonths(thisMonth(), -1)) ? addMonths(thisMonth(), -1) : choices[0]
  return (
    <>
      {w && choices.length > 0 && (
        <form action={startReportAction.bind(null, client.id)} className="panel mb-5 flex flex-wrap items-end gap-3">
          <label className="w-auto">Month<select name="month" defaultValue={mParam(pick)} className="w-auto">{choices.map((x) => <option key={x} value={mParam(x)}>{monthLabel(x)}</option>)}</select></label>
          <Submit>Start the report</Submit>
          <p className="sm m-0 basis-full">Saves that month’s numbers from the nightly pull. You can update them until the report goes to QA.</p>
        </form>
      )}
      {rows.length ? (
        <div className="panel overflow-x-auto p-0"><table className="table">
          <thead><tr><th>Month</th><th>Status</th><th>Sent to the client</th><th>Last change</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`${base}/${mParam(r.month)}`} className="font-semibold text-orange-soft">{monthLabel(r.month)}</Link></td>
              <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{stageLabel(flowOf(fl, r), r.status)}</span></td>
              <td>{r.sentAt ? when(r.sentAt) : <span className="sm">—</span>}</td>
              <td className="sm">{when(r.updatedAt)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="panel text-center text-muted">No reports for {client.name} yet.</p>}
    </>
  )
}
