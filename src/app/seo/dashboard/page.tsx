import Link from 'next/link'
import { and, eq, gte, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, seoReports, tasks } from '@/db/schema'
import { requireSuperAdminPage } from '@/lib/perm'
import { queue, seoClients } from '@/lib/seoData'
import { docsAt } from '@/lib/docflow'
import { SEO_KINDS } from '@/lib/format'
import { DRAFT, LIVE, REVIEW, SCHEDULED, addMonths, mParam, monthLabel, seoTypes, thisMonth, torontoDay } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { DeliveryBar } from '@/components/seo'

// SEO Hub → Dashboard (super admins only): a small tracker for each tab, with a link into it
export default async function SeoDashboard() {
  await requireSuperAdminPage()
  const month = thisMonth(), lastMonth = addMonths(month, -1), today = torontoDay()
  const weekAgo = new Date(Date.now() - 7 * 86_400_000)
  const [{ clients }, items, qa, docs, pub, recent, reports, allTasks] = await Promise.all([
    seoClients(),
    db.select({ clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status }).from(contentItems)
      .where(and(eq(contentItems.period, month), inArray(contentItems.kind, SEO_KINDS))),
    queue(['peer_qa', 'internal_qa', 'final_qa', 'qa_failed']),
    docsAt(['peer_qa', 'internal_qa', 'final_qa']),
    queue(['approved', 'scheduled']),
    db.select({ id: contentItems.id }).from(contentItems)
      .where(and(inArray(contentItems.status, LIVE), inArray(contentItems.kind, SEO_KINDS), gte(contentItems.publishedAt, weekAgo))),
    db.select({ clientId: seoReports.clientId, status: seoReports.status, sentAt: seoReports.sentAt }).from(seoReports).where(eq(seoReports.month, lastMonth)),
    db.select({ status: tasks.status, due: tasks.due }).from(tasks),
  ])

  // Clients: this month's deliverables against what each client's plan calls for
  const ours = items.filter((i) => clients.some((c) => c.id === i.clientId))
  const n = (l: string[]) => ours.filter((i) => l.includes(i.status)).length
  const target = clients.reduce((a, c) => a + seoTypes(c).reduce((b, t) => b + t.target, 0), 0)
  const live = n(LIVE), sched = n(SCHEDULED), review = n(REVIEW), draft = n(DRAFT)
  const st = (s: string) => ours.filter((i) => i.status === s).length

  // Reports: last month's, one per client
  const rep = clients.map((c) => reports.find((r) => r.clientId === c.id) ?? null)
  const openTasks = allTasks.filter((t) => t.status !== 'done')

  return (
    <>
      <PageHead title="Dashboard" note={<p className="-mt-3 mb-5 text-[13px] text-muted">Only super admins see this page. Deliverables are for {monthLabel(month)}; reports for {monthLabel(lastMonth)}.</p>} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Tracker title="Clients" href="/seo" big={live} of={target} label={`live of ${target} this month`}
          boxes={[['Not started', Math.max(0, target - live - sched - review - draft)], ['Draft', draft], ['In QA', st('peer_qa') + st('internal_qa') + st('final_qa')], ['With client', st('client_review')], ['Scheduled', sched], ['Live', live]]}>
          <DeliveryBar live={live} sched={sched} review={review} draft={draft} target={target} />
        </Tracker>

        <Tracker title="Quality Assurance" href="/seo/qa" big={qa.filter((r) => r.status !== 'qa_failed').length + docs.length} label="waiting for a check"
          boxes={[['QA1', qa.filter((r) => r.status === 'peer_qa').length, '/seo/qa?stage=qa1'], ['QA2', qa.filter((r) => r.status === 'internal_qa').length, '/seo/qa?stage=qa2'],
            ['Final QA', qa.filter((r) => r.status === 'final_qa').length, '/seo/qa?stage=final_qa'], ['Sent back', qa.filter((r) => r.status === 'qa_failed').length],
            ['Strategies', docs.filter((d) => d.subject === 'strategy').length], ['Reports', docs.filter((d) => d.subject === 'report').length]]} />

        <Tracker title="Publishing" href="/seo/publishing" big={pub.length} label="approved and not live yet"
          boxes={[['Needs a date', pub.filter((i) => i.status === 'approved' && !i.publishDate).length], ['Waiting for Grok', pub.filter((i) => i.status === 'approved' && i.publishDate).length],
            ['In WordPress', pub.filter((i) => i.status === 'scheduled').length], ['Live this week', recent.length]]} />

        <Tracker title="Reports" href={`/seo/reports?m=${mParam(lastMonth)}`} big={rep.filter((r) => r?.sentAt).length} of={clients.length} label={`${monthLabel(lastMonth)} reports sent`}
          boxes={[['Not started', rep.filter((r) => !r).length], ['Writing', rep.filter((r) => r && ['drafting', 'qa_failed'].includes(r.status)).length],
            ['In QA', rep.filter((r) => r && ['peer_qa', 'internal_qa', 'final_qa'].includes(r.status)).length], ['Not sent yet', rep.filter((r) => r?.status === 'published' && !r.sentAt).length],
            ['Sent', rep.filter((r) => r?.sentAt).length]]} />

        <Tracker title="Tasks" href="/seo/tasks" big={openTasks.length} label="open tasks"
          boxes={[['To do', openTasks.filter((t) => t.status === 'todo').length], ['Doing', openTasks.filter((t) => t.status === 'doing').length],
            ['Overdue', openTasks.filter((t) => t.due && t.due < today).length], ['Done', allTasks.length - openTasks.length]]} />
      </div>
    </>
  )
}

function Tracker({ title, href, big, of, label, boxes, children }: { title: string; href: string; big: number; of?: number; label: string; boxes: [string, number, string?][]; children?: React.ReactNode }) {
  return (
    <section className="panel flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="m-0">{title}</h2>
        <Link href={href} className="text-[13px] text-orange-soft no-underline hover:underline">Open →</Link>
      </header>
      <div>
        <b className="font-display text-[34px] leading-none font-normal">{big.toLocaleString('en-CA')}</b>
        {of != null && <span className="text-muted"> / {of.toLocaleString('en-CA')}</span>}
        <div className="mt-1.5 text-[11px] font-bold uppercase tracking-[.08em] text-muted">{label}</div>
      </div>
      {children}
      <div className="mt-auto grid grid-cols-3 gap-1.5">
        {boxes.map(([l, v, link]) => {
          const inner = <><b>{v.toLocaleString('en-CA')}</b><span className="truncate text-[11px] text-muted">{l}</span></>
          const box = 'grid justify-items-center rounded-md border border-line bg-[#1b1b1b] px-1 py-1.5 text-center'
          return link && v ? <Link key={l} href={link} className={`${box} no-underline hover:border-orange`}>{inner}</Link> : <div key={l} className={box}>{inner}</div>
        })}
      </div>
    </section>
  )
}
