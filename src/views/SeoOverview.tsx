import Link from 'next/link'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, seoReports, tasks } from '@/db/schema'
import { queue, seoClients } from '@/lib/seoData'
import { docsAt } from '@/lib/docflow'
import { lastNightly, nightlyOn } from '@/lib/nightly'
import { SEO_KINDS } from '@/lib/format'
import { DRAFT, LIVE, REVIEW, SCHEDULED, addMonths, mParam, monthLabel, seoTypes, thisMonth, torontoDay, when } from '@/lib/seo'
import { ClientLogo } from '@/components/ClientLogo'
import { DeliveryBar } from '@/components/seo'

// SEO Hub → Dashboard, the Dashboard toggle (super admins only; the page checks): a small tracker for each tab, with a
// link into it. The other toggles are Deliverables and Analytics (src/app/seo/page.tsx).
export async function SeoOverview() {
  const month = thisMonth(), lastMonth = addMonths(month, -1), nextMonth = addMonths(month, 1), today = torontoDay()
  const [{ clients }, items, qa, docs, pub, reports, allTasks, unindexed, nightly, ahead] = await Promise.all([
    seoClients(),
    db.select({ clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status }).from(contentItems)
      .where(and(eq(contentItems.period, month), inArray(contentItems.kind, SEO_KINDS))),
    queue(['peer_qa', 'internal_qa', 'final_qa', 'qa_failed']),
    docsAt(['peer_qa', 'internal_qa', 'final_qa']),
    queue(['approved', 'scheduled']),
    db.select({ clientId: seoReports.clientId, status: seoReports.status, sentAt: seoReports.sentAt }).from(seoReports).where(eq(seoReports.month, lastMonth)),
    db.select({ status: tasks.status, due: tasks.due, clientId: tasks.clientId }).from(tasks),
    db.select({ clientId: contentItems.clientId }).from(contentItems)
      .where(and(inArray(contentItems.status, LIVE), inArray(contentItems.kind, SEO_KINDS), inArray(contentItems.indexStatus, ['not_indexed', 'quota_exceeded']))),
    lastNightly(),
    // next month's keywords, the month being planned
    db.select({ clientId: contentItems.clientId, kind: contentItems.kind }).from(contentItems)
      .where(and(eq(contentItems.period, nextMonth), inArray(contentItems.kind, SEO_KINDS))),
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
  const REPORT_STAGE = (r: (typeof reports)[number] | null) => !r ? 'Not started' : r.sentAt ? 'Sent' : r.status === 'published' ? 'Not sent yet'
    : ['peer_qa', 'internal_qa', 'final_qa'].includes(r.status) ? 'In QA' : 'Writing'

  // one row per client: this month's deliverables, last month's report, next month's keywords against the target
  const rows = clients.map((c, k) => {
    const mine = ours.filter((i) => i.clientId === c.id), m = (l: string[]) => mine.filter((i) => l.includes(i.status)).length
    const t = seoTypes(c).reduce((a, x) => a + x.target, 0)
    return { c, target: t, live: m(LIVE), sched: m(SCHEDULED), review: m(REVIEW), draft: m(DRAFT), qa: m(['peer_qa', 'internal_qa', 'final_qa']), client: m(['client_review']),
      report: REPORT_STAGE(rep[k]), planned: ahead.filter((x) => x.clientId === c.id && seoTypes(c).some((y) => y.kind === x.kind)).length }
  })

  // Errors: data pulls that failed or stopped, and live pages Google hasn't indexed
  const stale = Date.now() - 2 * 86_400_000
  const errors = clients.flatMap((c) => {
    const out: { c: typeof c; what: string; why: string; href: string }[] = [], conn = `/agency/clients/${c.slug}/connections`
    if (c.analyticsError) out.push({ c, what: 'Analytics pull failed', why: c.analyticsError, href: conn })
    else if ((c.gscSite || c.ga4Property) && (!c.analyticsSyncedAt || c.analyticsSyncedAt.getTime() < stale)) out.push({ c, what: 'Analytics not pulled', why: c.analyticsSyncedAt ? 'No pull in the last 2 days.' : 'Never pulled.', href: conn })
    if (c.adsError) out.push({ c, what: 'Ads pull failed', why: c.adsError, href: conn })
    const ni = unindexed.filter((i) => i.clientId === c.id).length
    if (ni) out.push({ c, what: `${ni} live page${ni === 1 ? '' : 's'} not indexed`, why: 'Live, but Google hasn’t indexed them.', href: `/seo/clients/${c.slug}/deliverables` })
    return out
  })

  return (
    <>
      <p className="-mt-3 mb-5 text-[13px] text-muted">Only super admins see this view. Deliverables are for {monthLabel(month)}; reports for {monthLabel(lastMonth)}.</p>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="grid gap-4 lg:col-span-2">
        <section className="panel">
          <header className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Clients</h2><Link href="/seo?view=deliverables" className="text-[13px] text-orange-soft no-underline hover:underline">Open →</Link></header>
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Client</th><th className="w-[26%]">Delivered · {monthLabel(month)}</th><th className="num">Draft</th><th className="num">In QA</th><th className="num">Client</th><th>{monthLabel(lastMonth).split(' ')[0]} report</th><th className="num">Keywords · {monthLabel(nextMonth).split(' ')[0]}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.c.id}>
                <td><Link href={`/seo/clients/${r.c.slug}`} className="flex items-center gap-2.5 font-semibold no-underline"><ClientLogo client={r.c} size={26} /><span className="truncate">{r.c.name}</span></Link></td>
                <td><div className="flex items-center gap-2.5"><div className="min-w-0 flex-1"><DeliveryBar thin live={r.live} sched={r.sched} review={r.review} draft={r.draft} target={r.target} /></div><span className="tabular-nums text-[13px]"><b>{r.live}</b><span className="text-muted">/{r.target}</span></span></div></td>
                <td className="num">{r.draft || <span className="text-muted">0</span>}</td>
                <td className="num">{r.qa || <span className="text-muted">0</span>}</td>
                <td className="num">{r.client || <span className="text-muted">0</span>}</td>
                <td><Link href={`/seo/clients/${r.c.slug}/reports/${mParam(lastMonth)}`} className={`text-[13px] no-underline ${r.report === 'Sent' ? 'text-ink' : 'text-muted'} hover:text-orange-soft`}>{r.report}</Link></td>
                <td className="num text-[13px]"><Link href={`/seo/plan?c=${r.c.slug}`} className="no-underline hover:text-orange-soft"><b>{r.planned}</b><span className="text-muted">/{r.target || '–'}</span>{r.target > 0 && <span className={`ml-1.5 ${r.planned >= r.target ? 'text-orange-soft' : 'text-muted'}`}>{Math.round((r.planned / r.target) * 100)}%</span>}</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
        <section className={`panel flex flex-col gap-3 ${errors.length ? 'border-red/60' : ''}`}>
          <header className="flex items-center justify-between gap-3">
            <h2 className="m-0">Errors</h2>
            <b className={`font-display text-[28px] leading-none font-normal ${errors.length ? 'text-red' : 'text-muted'}`}>{errors.length}</b>
          </header>
          {errors.length ? <ul className="grid gap-1.5 sm:grid-cols-2">{errors.map((e, k) => (
            <li key={k}><Link href={e.href} title={e.why} className="flex items-center gap-2.5 rounded-md border border-line bg-[#1b1b1b] px-3 py-2 no-underline hover:border-red">
              <ClientLogo client={e.c} size={22} />
              <span className="grid min-w-0"><b className="truncate text-[13px]">{e.c.name}</b><span className="truncate text-xs text-red">{e.what}</span><span className="truncate text-[11px] text-muted">{e.why}</span></span>
            </Link></li>))}</ul>
            : <p className="m-0 text-sm text-muted">No errors. Every data pull worked and every live page is indexed.</p>}
          <p className={`m-0 border-t border-line pt-2 text-xs ${nightly?.ok === false ? 'text-red' : 'text-muted'}`} title={nightly?.note ?? undefined}>
            {!nightlyOn() ? 'Nightly data pull: off on this server (set NIGHTLY=on). Numbers only update with Sync.'
              : !nightly ? 'Nightly data pull: on, hasn’t run yet.'
              : `Nightly data pull: ${nightly.ok === null ? `running since ${when(nightly.startedAt)}` : `last run ${when(nightly.startedAt)}${nightly.ok ? '' : ' · finished with errors'}`}${nightly.note && nightly.ok !== null ? ` · ${nightly.note.split('\n').at(-1)}` : ''}`}
          </p>
        </section>
        </div>
        <div className="grid gap-4">
        <Tracker title="Clients" href="/seo?view=deliverables" big={live} of={target} label={`live of ${target} this month`}
          boxes={[['Not started', Math.max(0, target - live - sched - review - draft)], ['Draft', draft], ['In QA', st('peer_qa') + st('internal_qa') + st('final_qa')], ['With client', st('client_review')], ['Scheduled', sched], ['Live', live]]}>
          <DeliveryBar live={live} sched={sched} review={review} draft={draft} target={target} />
        </Tracker>

        <Tracker title="Quality Assurance" href="/seo/work?show=qa" big={qa.filter((r) => r.status !== 'qa_failed').length + docs.length} label="waiting for a check"
          boxes={[['QA1', qa.filter((r) => r.status === 'peer_qa').length, '/seo/work?show=qa&stage=qa1'], ['QA2', qa.filter((r) => r.status === 'internal_qa').length, '/seo/work?show=qa&stage=qa2'],
            ['Final QA', qa.filter((r) => r.status === 'final_qa').length, '/seo/work?show=qa&stage=final_qa'], ['Fixes needed', qa.filter((r) => r.status === 'qa_failed').length],
            ['Strategies', docs.filter((d) => d.subject === 'strategy').length], ['Reports', docs.filter((d) => d.subject === 'report').length]]} />

        <Tracker title="Reports" href={`/seo/reports?m=${mParam(lastMonth)}`} big={rep.filter((r) => r?.sentAt).length} of={clients.length} label={`${monthLabel(lastMonth)} reports sent`}
          boxes={[['Not started', rep.filter((r) => !r).length], ['Writing', rep.filter((r) => r && ['drafting', 'qa_failed'].includes(r.status)).length],
            ['In QA', rep.filter((r) => r && ['peer_qa', 'internal_qa', 'final_qa'].includes(r.status)).length], ['Not sent yet', rep.filter((r) => r?.status === 'published' && !r.sentAt).length],
            ['Sent', rep.filter((r) => r?.sentAt).length]]} />

        <Tracker title="Publishing" href="/seo/publishing" big={pub.length} label="approved and not live yet"
          boxes={[['Needs a date', pub.filter((i) => i.status === 'approved' && !i.publishDate).length], ['Dated', pub.filter((i) => i.status === 'approved' && i.publishDate).length],
            ['Scheduled', pub.filter((i) => i.status === 'scheduled').length]]} />

        <Tracker title="Tasks" href="/seo/tasks" big={openTasks.length} label="open tasks"
          boxes={[['To do', openTasks.filter((t) => t.status === 'todo').length], ['Doing', openTasks.filter((t) => t.status === 'doing').length],
            ['Overdue', openTasks.filter((t) => t.due && t.due < today).length]]} />
        </div>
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
        <div className="mt-1.5 text-[13px] font-medium text-muted">{label}</div>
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
