import Link from 'next/link'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { clients as clientsT, contentItems } from '@/db/schema'
import { InactiveClients } from '@/components/InactiveClients'
import { hiddenIds, notHidden } from '@/lib/hidden'
import { seoClients } from '@/lib/seoData'
import { shortUrl, SEO_KINDS } from '@/lib/format'
import { DRAFT, LIVE, REVIEW, SCHEDULED, addMonths, seoTypes, thisMonth, toPeriod, mParam } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { ClientLogo } from '@/components/ClientLogo'
import { DeliveryBar, BarLegend, MonthStep, PeriodSelect, monthQuery } from '@/components/seo'
import { PERIODS, periodQuery, resolvePeriod } from '@/lib/periods'
import { ClientsAnalytics } from '@/views/ClientsAnalytics'
import { requirePage, can, isSuperAdmin } from '@/lib/perm'
import { SeoOverview } from '@/views/SeoOverview'
import { RUNWAY_WARN_MONTHS, keywordRunway, monthsText } from '@/lib/keywordRunway'
import { PlanBoard } from '@/views/PlanBoard'

// SEO Hub → Dashboard: four toggles. Dashboard (super admins only: the trackers, src/views/SeoOverview.tsx), Deliverables
// (a card per client for the month), Planning (the planning board, src/views/PlanBoard.tsx, for people who plan: Content
// calendar Edit or Sign off) and Analytics (Analytics page access). Others open on Deliverables.
export default async function SeoDashboard({ searchParams }: { searchParams: Promise<{ m?: string; view?: string; p?: string; open?: string; by?: string }> }) {
  const me = await requirePage('clients'), seeNumbers = can(me, 'analytics'), boss = isSuperAdmin(me)
  const plans = can(me, 'calendar', 'edit') || can(me, 'calendar', 'signoff')
  const sp = await searchParams
  const view = sp.view === 'analytics' && seeNumbers ? 'analytics' : sp.view === 'planning' && plans ? 'planning' : sp.view === 'deliverables' || !boss ? 'deliverables' : 'dashboard'
  const analytics = view === 'analytics', allOpen = sp.open === '1', keep = { view: 'deliverables', open: allOpen ? '1' : '' }
  // Planning always opens on next month (the one being planned); the other views on this month
  const nextMonth = addMonths(thisMonth(), 1), m = toPeriod(sp.m) ?? (view === 'planning' ? nextMonth : thisMonth())
  const by = sp.by === 'type' ? 'type' : 'month'
  const planQuery = (x: string, b: string = by) => `?${new URLSearchParams({ view: 'planning', ...(x !== nextMonth ? { m: mParam(x) } : {}), ...(b === 'type' ? { by: 'type' } : {}) })}`
  const [{ clients }, items] = await Promise.all([
    seoClients(),
    view !== 'deliverables' ? [] : db.select({ clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status }).from(contentItems).where(and(eq(contentItems.period, m), inArray(contentItems.kind, SEO_KINDS))),
  ])
  // paused and lost SEO clients, folded under the cards so they can still be found
  const off = view !== 'deliverables' ? [] : (await db.select().from(clientsT).where(and(eq(clientsT.active, false), notHidden(clientsT.id, await hiddenIds()))).orderBy(clientsT.name)).filter((c) => seoTypes(c).length)
  const per = resolvePeriod(sp.p, sp.m)
  // clients with less than three months of keywords left to write (planned and not started, plus strategy topics not planned)
  const short = analytics ? [] : (await keywordRunway(clients)).filter((r) => r.months != null && r.months < RUNWAY_WARN_MONTHS).sort((a, b) => a.months! - b.months!)
  const warn = short.length > 0 && (
    <section className="mb-5 rounded-xl border border-amber/40 bg-amber-bg px-5 py-3.5 text-[14px] text-amber">
      <p className="m-0"><b>{short.length === 1 ? '1 client has' : `${short.length} clients have`} less than {RUNWAY_WARN_MONTHS} months of keywords left.</b> Plan more from their strategy, or start the next version of it.</p>
      <ul className="mt-2.5 flex flex-wrap gap-2">{short.map((r) => { const c = clients.find((x) => x.id === r.clientId)!
        const text = <>{c.name} · <b>{monthsText(r.months!)}</b> <span className="opacity-75">({r.left} left)</span></>
        return <li key={r.clientId}>{plans ? <Link href={`/seo/plan/strategy?c=${c.slug}`} className="inline-block rounded-full border border-amber/40 bg-black/30 px-3 py-1 text-[13px] no-underline hover:border-amber">{text}</Link> : <span className="inline-block rounded-full border border-amber/40 bg-black/30 px-3 py-1 text-[13px]">{text}</span>}</li> })}</ul>
    </section>
  )
  const head = (
    <PageHead title="Dashboard">
      <div className="flex flex-wrap items-center gap-3">
        {view === 'deliverables' && <Link href={`/seo${monthQuery(m, { view: 'deliverables', open: allOpen ? '' : '1' })}`} className="btn btn-ghost text-[13px]" aria-pressed={allOpen}>{allOpen ? 'Close all types' : 'Open all types'}</Link>}
        {view === 'planning' && <Link href="/seo/plan/strategy" className="btn btn-ghost text-[13px]">Strategy checklist</Link>}
        {analytics && <span className="text-[13px] text-muted">{per.label}</span>}
        {analytics && <PeriodSelect current={per.key} options={PERIODS.map(([k, l]) => ({ value: k, label: l, href: `/seo${periodQuery({ ...per, key: k, monthly: k === 'm' || k === 'my' }, { view: 'analytics' })}` }))} />}
        {analytics
          ? <MonthStep month={per.monthly ? per.month : thisMonth()} max={thisMonth()} href={(x) => `/seo?${new URLSearchParams({ view: 'analytics', m: mParam(x), ...(per.key === 'my' ? { p: 'my' } : {}) })}`} />
          : view === 'deliverables' ? <MonthStep month={m} href={(x) => `/seo${monthQuery(x, keep)}`} />
          : view === 'planning' && <MonthStep month={m} href={(x) => `/seo${planQuery(x)}`} />}
        <nav className="seg" aria-label="View">
          {boss && <Link href="/seo" aria-current={view === 'dashboard' ? 'page' : undefined}>Dashboard</Link>}
          <Link href={`/seo${monthQuery(analytics && per.monthly ? per.month : m, { view: 'deliverables' })}`} aria-current={view === 'deliverables' ? 'page' : undefined}>Deliverables</Link>
          {plans && <Link href="/seo?view=planning" aria-current={view === 'planning' ? 'page' : undefined}>Planning</Link>}
          {seeNumbers && <Link href={`/seo${monthQuery(m, { view: 'analytics' })}`} aria-current={analytics ? 'page' : undefined}>Analytics</Link>}
        </nav>
      </div>
    </PageHead>
  )
  if (analytics) return <>{head}<ClientsAnalytics list={clients} per={per} /></>
  if (view === 'dashboard') return <>{head}{warn}<SeoOverview /></>
  if (view === 'planning') return <>{head}{warn}<PlanBoard month={m} by={by} link={(b) => `/seo${planQuery(m, b)}`} /></>
  return (
    <>
      {head}
      {warn}
      {clients.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => {
            const mine = items.filter((i) => i.clientId === c.id)
            const types = seoTypes(c).map((t) => { const rs = mine.filter((i) => i.kind === t.kind), n = (l: string[]) => rs.filter((i) => l.includes(i.status)).length
              return { ...t, live: n(LIVE), sched: n(SCHEDULED), review: n(REVIEW), draft: n(DRAFT) } })
            const sum = (f: 'live' | 'sched' | 'review' | 'draft' | 'target') => types.reduce((a, t) => a + t[f], 0)
            const target = sum('target'), live = sum('live'), sched = sum('sched'), review = sum('review'), draft = sum('draft')
            const st = (s: string) => mine.filter((i) => i.status === s).length
            const href = `/seo/clients/${c.slug}`
            const qaHref = (stage: string) => `/seo/work?show=qa&stage=${stage}&c=${c.slug}&m=${mParam(m)}`
            const pills: [string, number, string, string?][] = [['Not started', Math.max(0, target - live - sched - review - draft), 'bg-panel-2'], ['Draft', draft, 's-draft'], ['QA1', st('peer_qa'), 's-review', qaHref('qa1')], ['QA2', st('internal_qa'), 's-review', qaHref('qa2')], ['Final QA', st('final_qa'), 's-review', qaHref('final_qa')], ['Client', st('client_review'), 's-review'], ['Scheduled', sched, 's-sched'], ['Live', live, 's-live']]
            return (
              <article key={c.id} className="panel relative flex flex-col gap-4 hover:ring-1 hover:ring-orange">
                <header className="flex items-center gap-3">
                  <ClientLogo client={c} size={40} />
                  <div className={`grid min-w-0 flex-1 ${types.length ? 'pr-36' : ''}`}><Link href={href} className="truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>{c.website && <span className="truncate text-xs text-muted">{shortUrl(c.website)}</span>}</div>
                </header>
                <div>
                  <div className="mb-1.5 flex justify-between text-sm"><span className="text-[13px] font-medium text-muted">Delivered</span><span><b>{live}</b><span className="text-muted"> / {target} live</span></span></div>
                  <DeliveryBar live={live} sched={sched} review={review} draft={draft} target={target} />
                </div>
                {types.length > 0 && (
                  <details className="group -mt-4 open:mt-0" open={allOpen}>
                    <summary className="absolute top-[30px] right-5 z-10 flex cursor-pointer list-none items-center gap-1.5 text-[13px] text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                      <span>{types.length} deliverable type{types.length === 1 ? '' : 's'}</span>
                      <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
                    </summary>
                    <ul className="relative z-10 grid gap-2">
                      {types.map((t) => <li key={t.kind} className="grid grid-cols-[120px_1fr_44px] items-center gap-3 text-[13px]"><span className="truncate text-muted">{t.label}</span><DeliveryBar thin live={t.live} sched={t.sched} review={t.review} draft={t.draft} target={t.target} /><span className="text-right tabular-nums"><b>{t.live}</b><span className="text-muted">/{t.target || '–'}</span></span></li>)}
                    </ul>
                  </details>
                )}
                <footer className="mt-auto grid grid-cols-4 gap-1.5 border-t border-line pt-3">
                  {pills.map(([l, n, cls, link]) => { const inner = <><span className="flex items-center justify-center gap-1"><i className={`inline-block size-2 rounded-sm ${cls}`} /><b>{n}</b></span><span className="truncate text-[11px] text-muted">{l}</span></>
                    const box = 'grid justify-items-center rounded-md border border-line bg-[#1b1b1b] px-1 py-1.5 text-center'
                    return link && n ? <Link key={l} href={link} className={`${box} relative z-10 no-underline hover:border-orange hover:bg-panel-2`}>{inner}</Link> : <div key={l} className={box}>{inner}</div> })}
                </footer>
              </article>
            )
          })}
        </div>
      ) : <p className="panel text-center text-muted">No SEO clients yet. Give a client SEO deliverables in the Agency Hub (Settings).</p>}
      <BarLegend />
      <InactiveClients list={off} href={(slug) => `/seo/clients/${slug}`} hint="Off the main pages, and the AI doesn’t write for them. Their pages still open." />
    </>
  )
}
