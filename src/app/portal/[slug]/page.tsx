import Link from 'next/link'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, seoReports, strategyRounds } from '@/db/schema'
import { portalPage, VISIBLE } from '@/lib/portal'
import { performance } from '@/lib/data'
import { compact, pct } from '@/lib/format'
import { LIVE, addMonths, thisMonth, toPeriod, monthLabel, mParam, itemName, typesFor, typeOne, cap } from '@/lib/seo'
import { Change } from '@/components/Stat'
import { DeliveryBar, MonthStep, monthQuery } from '@/components/seo'
import { StatusTag } from './StatusTag'

const STAGES: [string, string, string[]][] = [['production', 'In production', ['planned', 'drafting', 'needs_image', 'peer_qa', 'internal_qa', 'final_qa', 'qa_failed']], ['revising', 'We’re revising', ['changes_requested']], ['you', 'Waiting for you', ['client_review']], ['approved', 'Approved', ['approved', 'scheduled']], ['live', 'Live', LIVE]]

// the client's dashboard: what's waiting for them, where everything is, and how search is doing
export default async function PortalHome({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string }> }) {
  const { slug } = await params
  const ctx = await portalPage(slug)
  if (ctx.locked) return null
  const { client, me } = ctx, base = `/portal/${slug}`, m = toPeriod((await searchParams).m) ?? thisMonth()
  // every item counts toward the stages; only passed-QA items are shown by name
  const [all, perf, [strategy], [report]] = await Promise.all([
    db.select({ id: contentItems.id, kind: contentItems.kind, status: contentItems.status, period: contentItems.period, slot: contentItems.slot, keyword: contentItems.keyword, title: contentItems.title, publishedAt: contentItems.publishedAt })
      .from(contentItems).where(eq(contentItems.clientId, client.id)),
    performance(28),
    // the strategy waiting for their approval, and the latest monthly report (src/lib/docflow.ts)
    ctx.seo ? db.select({ id: strategyRounds.id }).from(strategyRounds).where(and(eq(strategyRounds.clientId, client.id), eq(strategyRounds.status, 'client_review'))).limit(1) : [],
    ctx.seo ? db.select({ month: seoReports.month }).from(seoReports).where(and(eq(seoReports.clientId, client.id), eq(seoReports.status, 'published'))).orderBy(desc(seoReports.month)).limit(1) : [],
  ])
  const shown = all.filter((i) => VISIBLE.includes(i.status)), n = (l: string[]) => all.filter((i) => l.includes(i.status)).length
  const waiting = shown.filter((i) => i.status === 'client_review').sort((a, b) => String(a.period).localeCompare(String(b.period)))
  const revising = shown.filter((i) => i.status === 'changes_requested')
  const live = shown.filter((i) => LIVE.includes(i.status)).sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))
  const name = (i: (typeof all)[number]) => (i.kind === 'gbp' ? itemName(i) : i.title || i.keyword || 'Untitled')
  const first = (me.name || '').split(/\s/)[0], P = perf.seo.get(client.id), total = waiting.length + (strategy ? 1 : 0)
  const types = [...typesFor(client, 'seo'), ...typesFor(client, 'marketing')], inMonth = all.filter((i) => i.period === m)
  return (
    <>
      <h1 className="mb-5">{total ? `${first ? `Hi ${first}, ` : ''}${total} item${total === 1 ? ' is' : 's are'} waiting for you` : `${first ? `Hi ${first}. ` : ''}You’re all caught up`}</h1>
      {strategy && (
        <Link href={`${base}/strategy`} className="panel mb-5 flex flex-wrap items-center justify-between gap-3 border-orange no-underline hover:ring-1 hover:ring-orange">
          <span><b className="text-orange-soft">Your SEO strategy is ready for your review</b><span className="sm block">Read it and ask about anything, then approve it or ask for changes.</span></span><span className="btn btn-sm">Open the strategy →</span>
        </Link>
      )}
      {report && report.month >= addMonths(thisMonth(), -2) && (
        <Link href={`${base}/reports/${mParam(report.month)}`} className="panel mb-5 flex flex-wrap items-center justify-between gap-3 no-underline hover:ring-1 hover:ring-orange">
          <span><b>Your {monthLabel(report.month)} SEO report is ready</b><span className="sm block">The month’s numbers and what they mean for you.</span></span><span className="btn btn-sm">Read the report →</span>
        </Link>
      )}
      {waiting.length > 0 && (
        <section className="panel mb-4 border-orange">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="m-0">Ready for your review</h2><div className="flex gap-2"><Link href={`${base}/review`} className="btn btn-sm">See all →</Link><Link href={`${base}/items/${waiting[0].id}?run=1`} className="btn btn-sm btn-primary">▶ Start review ({waiting.length})</Link></div></div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{waiting.slice(0, 6).map((i) => <Link key={i.id} href={`${base}/items/${i.id}`} className="grid gap-1 rounded-lg bg-[#1b1b1b] p-3 no-underline hover:ring-1 hover:ring-orange"><span className="sm">{cap(typeOne(client, i.kind))} · {monthLabel(i.period)}</span><b>{name(i)}</b></Link>)}</div>
        </section>
      )}
      <section className="panel mb-4">
        <h2>Where everything is</h2>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">{STAGES.map(([k, l, sts]) => { const c = n(sts); return <li key={k} className={`grid rounded-lg px-3 py-2.5 ${k === 'you' && c ? 'bg-orange-bg' : 'bg-[#1b1b1b]'}`}><b className="font-display text-3xl leading-none font-normal">{c}</b><span className="mt-1 text-xs text-muted">{l}</span></li> })}</ol>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          {types.length > 0 && (
            <section className="panel">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="m-0">This month’s work</h2><MonthStep month={m} href={(x) => `${base}${monthQuery(x)}`} max={addMonths(thisMonth(), 1)} /></div>
              <div className="grid gap-4">{types.map((t) => { const rs = inMonth.filter((i) => i.kind === t.kind), c = (l: string[]) => rs.filter((i) => l.includes(i.status)).length
                return <div key={t.kind}><div className="mb-1.5 flex justify-between text-sm"><span>{t.label}</span><span className="text-muted"><b className="text-ink">{c(LIVE)}</b> of {t.target || rs.length} live</span></div><DeliveryBar live={c(LIVE)} sched={c(['approved', 'scheduled'])} review={c(['client_review'])} draft={rs.length - c([...LIVE, 'client_review', 'approved', 'scheduled'])} target={t.target} /></div> })}</div>
            </section>
          )}
          {P && ctx.seo && (
            <section className="panel">
              <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Search · last 28 days</h2><Link href={`${base}/analytics`} className="btn btn-sm">Open analytics →</Link></div>
              <div className="stats m-0 grid-cols-2">
                {[['Clicks from Google', P.clicks, P.clicksPrev], ['Visits from search', P.sessions, P.sessionsPrev]].map(([l, v, p]) => <div key={l as string} className="stat bg-[#1b1b1b]"><span>{l}</span><b>{compact(v as number)}</b><small><Change value={pct(v as number, p as number)} /> vs the 28 days before</small></div>)}
              </div>
            </section>
          )}
        </div>
        <div className="grid content-start gap-4">
          <section className="panel">
            <h2>We’re revising{revising.length ? ` (${revising.length})` : ''}</h2>
            {revising.length ? <ul className="grid gap-1">{revising.slice(0, 6).map((i) => <li key={i.id}><Link href={`${base}/items/${i.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 no-underline hover:bg-panel-2"><span className="truncate">{name(i)}</span><StatusTag status={i.status} /></Link></li>)}</ul> : <p className="text-muted">Nothing being revised.</p>}
          </section>
          <section className="panel">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Recently published</h2><Link href={`${base}/review?show=live`} className="btn btn-sm">All →</Link></div>
            {live.length ? <ul className="grid gap-1">{live.slice(0, 6).map((i) => <li key={i.id}><Link href={`${base}/items/${i.id}`} className="grid rounded-md px-2 py-1.5 no-underline hover:bg-panel-2"><b className="truncate">{name(i)}</b><span className="text-xs text-muted">{cap(typeOne(client, i.kind))} · {monthLabel(i.period)}</span></Link></li>)}</ul> : <p className="text-muted">Nothing live yet.</p>}
          </section>
        </div>
      </div>
    </>
  )
}
