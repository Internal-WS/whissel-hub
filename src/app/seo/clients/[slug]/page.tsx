import Link from 'next/link'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { tasks } from '@/db/schema'
import { seoClient, clientItems, team } from '@/lib/seoData'
import { performance } from '@/lib/data'
import { compact, pct } from '@/lib/format'
import { DRAFT, LIVE, REVIEW, SCHEDULED, TEAM_STAGES, seoTypes, thisMonth, toPeriod, itemName, monthLabel, typeOne, cap, personName } from '@/lib/seo'
import { Change } from '@/components/Stat'
import { DeliveryBar, BarLegend, MonthStep, monthQuery, StatusPill, IndexPill, Ext } from '@/components/seo'
import { DueChip } from '@/components/Due'
import { requirePage, can, isSuperAdmin } from '@/lib/perm'

export default async function SeoOverview({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string }> }) {
  const me = await requirePage('clients'), boss = isSuperAdmin(me), seeNumbers = can(me, 'analytics')
  const { slug } = await params, m = toPeriod((await searchParams).m) ?? thisMonth()
  const client = await seoClient(slug), base = `/seo/clients/${slug}`
  const [items, perf, open, people] = await Promise.all([
    clientItems(client.id), seeNumbers ? performance(28) : null,
    boss ? db.select().from(tasks).where(and(eq(tasks.clientId, client.id), inArray(tasks.status, ['todo', 'doing']))) : Promise.resolve([]),
    team(),
  ])
  const inMonth = items.filter((i) => i.period === m), n = (l: string[]) => items.filter((i) => l.includes(i.status)).length
  const attention = items.map((i) => ({ i, why: i.status === 'qa_failed' ? 'Sent back in QA' : i.status === 'changes_requested' ? 'Client asked for changes' : i.status === 'needs_image' ? 'Needs an image'
    : LIVE.includes(i.status) && ['not_indexed', 'quota_exceeded'].includes(i.indexStatus) ? 'Not indexed' : null })).filter((x) => x.why)
  const live = items.filter((i) => LIVE.includes(i.status)).sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))
  const P = perf?.seo.get(client.id), pmap = new Map(people.map((p) => [p.id, p]))
  const openTasks = open.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  return (
    <>
      <section className="panel mb-4">
        <h2>Pipeline</h2>
        <ol className="grid grid-cols-4 gap-2 md:grid-cols-8">
          {TEAM_STAGES.map(([k, label, sts]) => { const c = n(sts)
            return <li key={k} className={`grid rounded-lg px-3 py-2.5 ${['qa', 'final'].includes(k) && c ? 'bg-orange-bg' : 'bg-[#1b1b1b]'}`}><b className="font-display text-3xl leading-none font-normal">{c}</b><span className="truncate text-xs text-muted">{label}</span></li> })}
        </ol>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <section className="panel">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="m-0">Delivery</h2><MonthStep month={m} href={(x) => `${base}${monthQuery(x)}`} /></div>
            <div className="grid gap-4">
              {seoTypes(client).map((t) => { const rs = inMonth.filter((i) => i.kind === t.kind), c = (l: string[]) => rs.filter((i) => l.includes(i.status)).length
                return <div key={t.kind}><div className="mb-1.5 flex justify-between text-sm"><span>{t.label}</span><span className="text-muted"><b className="text-ink">{c(LIVE)}</b> of {t.target} live</span></div><DeliveryBar live={c(LIVE)} sched={c(SCHEDULED)} review={c(REVIEW)} draft={c(DRAFT)} target={t.target} /></div> })}
            </div>
            <BarLegend />
          </section>
          {seeNumbers && <section className="panel">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Search · last 28 days</h2><Link href={`${base}/analytics`} className="btn btn-sm">Open analytics →</Link></div>
            {P ? (
              <div className="stats m-0 grid-cols-2 sm:grid-cols-4">
                {[['Clicks', P.clicks, P.clicksPrev], ['Visits from search', P.sessions, P.sessionsPrev], ['Leads from search', P.leads, P.leadsPrev], ['AI visibility', P.ai, P.aiPrev]].map(([l, v, p]) => (
                  <div key={l as string} className="stat bg-[#1b1b1b]"><span>{l}</span><b>{v == null ? '—' : l === 'AI visibility' ? `${(v as number).toFixed(1)}%` : compact(v as number)}</b><small><Change value={l === 'AI visibility' ? (v != null && p != null ? (v as number) - (p as number) : null) : pct(v as number, p as number)} unit={l === 'AI visibility' ? ' pts' : '%'} digits={l === 'AI visibility' ? 1 : 0} /></small></div>))}
              </div>
            ) : <p className="text-muted">Not connected yet.{can(me, 'analytics', 'edit') && <> <Link href={`/agency/clients/${slug}/connections`} className="text-orange-soft">Connect Search Console, GA4 and AIclicks</Link>.</>}</p>}
          </section>}
        </div>
        <section className="panel content-start">
          <h2>Needs attention{attention.length ? ` (${attention.length})` : ''}</h2>
          {attention.length ? <ul className="grid gap-1">{attention.slice(0, 8).map(({ i, why }) => (
            <li key={i.id}><Link href={`/seo/items/${i.id}`} className="grid gap-0.5 rounded-lg px-3 py-2.5 no-underline hover:bg-panel-2"><span className="flex items-center justify-between gap-2"><b className="truncate">{itemName(i)}</b><StatusPill status={i.status} /></span><span className="text-xs text-muted">{typeOne(client, i.kind)} · {monthLabel(i.period)} · <span className="text-red">{why}</span></span></Link></li>))}</ul>
            : <p className="text-muted">Nothing flagged.</p>}
          {attention.length > 8 && <p className="sm mt-2">And {attention.length - 8} more.</p>}
        </section>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="panel">
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Recently published</h2><Link href={`${base}/deliverables`} className="btn btn-sm">All deliverables →</Link></div>
          {live.length ? <table className="table"><thead><tr><th>Page</th><th>Type</th><th>Indexing</th><th>Link</th></tr></thead><tbody>
            {live.slice(0, 6).map((i) => <tr key={i.id}><td><Link href={`/seo/items/${i.id}`} className="font-semibold no-underline hover:underline">{itemName(i)}</Link></td><td className="whitespace-nowrap text-muted">{cap(typeOne(client, i.kind))}</td><td>{i.kind === 'gbp' ? <span className="sm">—</span> : <IndexPill status={i.indexStatus} />}</td><td>{i.kind === 'gbp' ? <span className="sm">On Google</span> : <Ext url={i.liveUrl} />}</td></tr>)}
          </tbody></table> : <p className="text-muted">Nothing live yet.</p>}
        </section>
        {boss && <section className="panel">
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Open tasks{openTasks.length ? ` (${openTasks.length})` : ''}</h2><Link href={`/seo/tasks?who=all&c=${slug}`} className="btn btn-sm">Task board →</Link></div>
          <div className="grid gap-1">
            {openTasks.slice(0, 6).map((t) => <Link key={t.id} href={`/seo/tasks/${t.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm no-underline hover:bg-panel-2"><span className={`dot ${t.status === 'doing' ? 'bg-orange' : 'bg-muted'}`} /><span className="truncate">{t.title}</span><span className="ml-auto whitespace-nowrap text-xs text-muted">{personName(pmap.get(t.assigneeId ?? '')) || 'Unassigned'} <DueChip due={t.due} status={t.status} /></span></Link>)}
            {!openTasks.length && <p className="text-muted">No open tasks.</p>}
          </div>
          <Link href={`/seo/tasks?new=1&who=all&c=${slug}`} className="btn btn-sm mt-3">+ Add a task</Link>
        </section>}
      </div>
    </>
  )
}
