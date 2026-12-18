import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { seoReports } from '@/db/schema'
import { requirePage, can } from '@/lib/perm'
import { seoClients, team } from '@/lib/seoData'
import { STATUS_PILL, addMonths, mParam, personName, thisMonth, when } from '@/lib/seo'
import { flows } from '@/lib/workflow'
import { flowOf, ownerText, stepOf } from '@/lib/flow'
import { stageLabel } from '@/components/DocFlow'
import { PageHead } from '@/components/PageHead'
import { MonthStep } from '@/components/seo'
import { Submit } from '@/components/Buttons'
import { startReportAction } from '@/actions/docs'

// every SEO client's report for one month (last month by default): not started, being written, in QA, in the portal, sent
export default async function ReportsOverview({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const me = await requirePage('reports'), w = can(me, 'reports', 'edit'), sp = await searchParams
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? '') && `${sp.m}-01` <= thisMonth() ? `${sp.m}-01` : addMonths(thisMonth(), -1)
  const [{ clients }, reports, fl, people] = await Promise.all([seoClients(), db.select().from(seoReports).where(eq(seoReports.month, month)), flows(), team()])
  const who = (id: string) => personName(people.find((p) => p.id === id)) || 'Someone'
  const rows = clients.map((c) => ({ c, r: reports.find((r) => r.clientId === c.id) ?? null }))
  const groups: [string, (x: (typeof rows)[number]) => boolean][] = [
    ['Not started', (x) => !x.r], ['Writing', (x) => !!x.r && ['drafting', 'qa_failed'].includes(x.r.status)],
    ['In QA', (x) => !!x.r && ['peer_qa', 'internal_qa', 'final_qa'].includes(x.r.status)],
    ['Not sent yet', (x) => x.r?.status === 'published' && !x.r.sentAt], ['Sent', (x) => !!x.r?.sentAt],
  ]
  return (
    <>
      <PageHead title="Monthly reports">
        <MonthStep month={month} href={(x) => `/seo/reports?m=${mParam(x)}`} max={thisMonth()} />
      </PageHead>
      <div className="stats grid-cols-2 md:grid-cols-5">
        {groups.map(([l, f]) => <div key={l} className="stat"><span>{l}</span><b>{rows.filter(f).length}</b></div>)}
      </div>
      {rows.length ? (
        <div className="panel overflow-x-auto p-0"><table className="table">
          <thead><tr><th>Client</th><th>Status</th><th>Waiting for</th><th>Sent to the client</th><th /></tr></thead>
          <tbody>{rows.map(({ c, r }) => {
            const f = r && flowOf(fl, r), st = f && r && stepOf(f, r.status)
            const href = `/seo/clients/${c.slug}/reports/${mParam(month)}`
            return (
              <tr key={c.id}>
                <td><Link href={r ? href : `/seo/clients/${c.slug}/reports`} className="font-semibold">{c.name}</Link></td>
                <td>{r ? <span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{stageLabel(f ?? null, r.status)}</span> : <span className="sm">Not started</span>}</td>
                <td className="sm">{st?.stepType === 'review' ? ownerText(st, who, r?.submittedBy) : st?.stepType === 'work' ? 'The writer' : r?.status === 'published' && !r.sentAt ? 'Someone to email the link' : '—'}</td>
                <td>{r?.sentAt ? when(r.sentAt) : <span className="sm">—</span>}</td>
                <td className="text-right">{r ? <Link href={href} className="btn btn-sm">Open</Link>
                  : w && <form action={startReportAction.bind(null, c.id)}><input type="hidden" name="month" value={mParam(month)} /><input type="hidden" name="from" value="overview" /><Submit className="btn btn-sm">Start</Submit></form>}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      ) : <p className="panel text-center text-muted">No active SEO clients.</p>}
    </>
  )
}
