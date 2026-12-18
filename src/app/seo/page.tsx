import Link from 'next/link'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { seoClients } from '@/lib/seoData'
import { performance } from '@/lib/data'
import { compact, pct, shortUrl, SEO_KINDS } from '@/lib/format'
import { DRAFT, LIVE, REVIEW, SCHEDULED, seoTypes, thisMonth, toPeriod, mParam } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { ClientLogo } from '@/components/ClientLogo'
import { Change } from '@/components/Stat'
import { DeliveryBar, BarLegend, MonthStep, monthQuery } from '@/components/seo'
import { resolvePeriod, periodQuery } from '@/lib/periods'
import { ClientsAnalytics } from '@/views/ClientsAnalytics'
import { requirePage, can } from '@/lib/perm'

export default async function SeoClients({ searchParams }: { searchParams: Promise<{ m?: string; view?: string; p?: string; open?: string }> }) {
  const me = await requirePage('clients'), seeNumbers = can(me, 'analytics')
  const sp = await searchParams, analytics = sp.view === 'analytics' && seeNumbers, allOpen = sp.open === '1', keep = { open: allOpen ? '1' : '' }
  const m = toPeriod(sp.m) ?? thisMonth()
  const [{ clients, hidden }, perf, items] = await Promise.all([
    seoClients(), analytics || !seeNumbers ? null : performance(28),
    analytics ? [] : db.select({ clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status }).from(contentItems).where(and(eq(contentItems.period, m), inArray(contentItems.kind, SEO_KINDS))),
  ])
  const per = resolvePeriod(sp.p, sp.m)
  const head = (
    <PageHead title="Clients" note={hidden ? <Link href="/agency/onboarding" className="-mt-3 mb-4 inline-block text-[13px] text-muted no-underline hover:text-orange-soft">{hidden} client{hidden === 1 ? ' is' : 's are'} onboarding and hidden here · see Onboarding →</Link> : null}>
      <div className="flex flex-wrap items-center gap-3">
        {analytics
          ? per.monthly && <MonthStep month={per.month} href={(x) => `/seo${periodQuery({ ...per, month: x }, { view: 'analytics' })}`} max={thisMonth()} />
          : <MonthStep month={m} href={(x) => `/seo${monthQuery(x, keep)}`} />}
        <nav className="chips" aria-label="View">
          <Link href={`/seo${monthQuery(analytics && per.monthly ? per.month : m)}`} aria-current={analytics ? undefined : 'page'}>Deliverables</Link>
          {seeNumbers && <Link href={`/seo${monthQuery(m, { view: 'analytics' })}`} aria-current={analytics ? 'page' : undefined}>Analytics</Link>}
        </nav>
        {!analytics && <Link href={`/seo${monthQuery(m, { open: allOpen ? '' : '1' })}`} className="btn btn-ghost text-[13px]" aria-pressed={allOpen}>{allOpen ? 'Close all types' : 'Open all types'}</Link>}
      </div>
    </PageHead>
  )
  if (analytics) return <>{head}<ClientsAnalytics list={clients} per={per} /></>
  return (
    <>
      {head}
      {clients.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => {
            const mine = items.filter((i) => i.clientId === c.id)
            const types = seoTypes(c).map((t) => { const rs = mine.filter((i) => i.kind === t.kind), n = (l: string[]) => rs.filter((i) => l.includes(i.status)).length
              return { ...t, live: n(LIVE), sched: n(SCHEDULED), review: n(REVIEW), draft: n(DRAFT) } })
            const sum = (f: 'live' | 'sched' | 'review' | 'draft' | 'target') => types.reduce((a, t) => a + t[f], 0)
            const target = sum('target'), live = sum('live'), sched = sum('sched'), review = sum('review'), draft = sum('draft')
            const st = (s: string) => mine.filter((i) => i.status === s).length
            const P = perf?.seo.get(c.id), href = `/seo/clients/${c.slug}`
            const qaHref = (stage: string) => `/seo/qa?stage=${stage}&c=${c.slug}&m=${mParam(m)}`
            const pills: [string, number, string, string?][] = [['Not started', Math.max(0, target - live - sched - review - draft), 'bg-panel-2'], ['Draft', draft, 's-draft'], ['QA1', st('peer_qa'), 's-review', qaHref('qa1')], ['QA2', st('internal_qa'), 's-review', qaHref('qa2')], ['Final QA', st('final_qa'), 's-review', qaHref('final_qa')], ['Client', st('client_review'), 's-review'], ['Scheduled', sched, 's-sched'], ['Live', live, 's-live']]
            return (
              <article key={c.id} className="panel relative flex flex-col gap-4 hover:ring-1 hover:ring-orange">
                <header className="flex items-center gap-3">
                  <ClientLogo client={c} size={40} />
                  <div className="grid min-w-0 flex-1"><Link href={href} className="truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>{c.website && <span className="truncate text-xs text-muted">{shortUrl(c.website)}</span>}</div>
                  {P?.clicks != null && <div className="text-right"><b className="font-display text-[28px] leading-none font-normal">{compact(P.clicks)}</b><div className="text-[11px] text-muted">clicks · 28d<Change value={pct(P.clicks, P.clicksPrev)} /></div></div>}
                </header>
                <div>
                  <div className="mb-1.5 flex justify-between text-sm"><span className="text-[11px] font-bold uppercase tracking-[.08em] text-muted">Delivered</span><span><b>{live}</b><span className="text-muted"> / {target} live</span></span></div>
                  <DeliveryBar live={live} sched={sched} review={review} draft={draft} target={target} />
                </div>
                {types.length > 0 && (
                  <details className="group relative z-10" open={allOpen}>
                    <summary className="flex cursor-pointer list-none items-center justify-between rounded-md text-[13px] text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                      <span>{types.length} deliverable type{types.length === 1 ? '' : 's'}</span>
                      <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
                    </summary>
                    <ul className="mt-3 grid gap-2">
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
    </>
  )
}
