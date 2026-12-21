import Link from 'next/link'
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm'
import { db } from '@/db'
import { analyticsDaily, pageMetrics, gbpDaily, gbpLocationsCurrent } from '@/db/schema'
import { seoClient, clientItems } from '@/lib/seoData'
import { compact, pct, ago, shortDay } from '@/lib/format'
import { itemName, pageKeyOf, thisMonth, typeOne } from '@/lib/seo'
import { PERIODS, periodQuery, resolvePeriod, totals } from '@/lib/periods'
import { Change } from '@/components/Stat'
import { DailyChart } from '@/components/DailyChart'
import { MonthStep } from '@/components/seo'
import { requirePage, can, isSuperAdmin } from '@/lib/perm'
import { Submit } from '@/components/Buttons'
import { syncAnalytics } from '@/actions/sync'
import { isSyncing } from '@/lib/syncRuns'

const OPTIONS = [['28', 'Last 28 days'], ...PERIODS] as const

// a client's search numbers: Search Console and GA4 (team and portal; the portal page checks the client's access)
export async function AnalyticsView({ slug, sp, portal }: { slug: string; sp: { p?: string; m?: string }; portal?: boolean }) {
  const me = portal ? null : await requirePage('analytics')
  const client = await seoClient(slug), per = resolvePeriod(sp.p, sp.m, '28')
  const q = (x: typeof per) => periodQuery(x, {}, '28') || '?'
  const from = [per.cur.start, per.prev.start].sort()[0]
  const [rows, pages, items, gbpRows, gbpLocs] = await Promise.all([
    db.select().from(analyticsDaily).where(and(eq(analyticsDaily.clientId, client.id), gte(analyticsDaily.day, from), lte(analyticsDaily.day, per.cur.end))).orderBy(asc(analyticsDaily.day)),
    db.select().from(pageMetrics).where(eq(pageMetrics.clientId, client.id)).orderBy(desc(pageMetrics.clicks)).limit(25),
    clientItems(client.id),
    client.gbpLocations.length ? db.select().from(gbpDaily).where(and(eq(gbpDaily.clientId, client.id), gte(gbpDaily.day, from), lte(gbpDaily.day, per.cur.end))) : Promise.resolve([]),
    client.gbpLocations.length ? db.select().from(gbpLocationsCurrent).where(eq(gbpLocationsCurrent.clientId, client.id)).orderBy(asc(gbpLocationsCurrent.title)) : Promise.resolve([]),
  ])
  // Business Profile totals for a period, all locations together; null when nothing was pulled for it
  const gbpSum = (r: { start: string; end: string }) => {
    const inRange = gbpRows.filter((g) => g.day >= r.start && g.day <= r.end)
    if (!inRange.length) return null
    const t = { views: 0, calls: 0, directions: 0, website: 0, bookings: 0 }
    for (const g of inRange) { t.views += g.searchViews + g.mapsViews; t.calls += g.calls; t.directions += g.directions; t.website += g.websiteClicks; t.bookings += g.bookings }
    return t
  }
  const gCur = gbpSum(per.cur), gPrev = gbpSum(per.prev)
  const gbpTiles = (['views', 'calls', 'directions', 'website'] as const).map((k) => ({ k, l: { views: 'Profile views', calls: 'Calls', directions: 'Direction requests', website: 'Website clicks' }[k], v: gCur?.[k] ?? null, p: gPrev?.[k] ?? null }))
  const cur = totals(rows, per.cur), prev = totals(rows, per.prev)
  const tiles = [
    { l: 'Clicks from Google', v: cur.clicks, p: prev.clicks, f: compact },
    { l: 'Times shown', v: cur.impressions, p: prev.impressions, f: compact },
    { l: 'Avg position', v: cur.position, p: prev.position, f: (x: number) => x.toFixed(1), lower: true },
    { l: 'Visits from search', v: cur.sessions, p: prev.sessions, f: compact },
    { l: 'Leads from search', v: cur.leads, p: prev.leads, f: compact },
  ]
  const byKey = new Map(items.filter((i) => i.liveUrl).map((i) => [pageKeyOf(i.liveUrl), i]))
  const connected = client.gscSite || client.ga4Property || client.gbpLocations.length
  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
        {/* super admins: pull this client's Search Console, GA4 and Business Profile now (never DataForSEO) */}
        {!portal && connected && isSuperAdmin(me) && (isSyncing(slug)
          ? <span className="btn btn-sm pointer-events-none opacity-70">Syncing…</span>
          : <form action={syncAnalytics.bind(null, slug)}><Submit className="btn btn-sm">Sync now</Submit></form>)}
        <p className="sm">{connected ? <>Numbers updated {ago(client.analyticsSyncedAt)}{!portal && client.analyticsError && <span className="text-red"> · Problem: {client.analyticsError}</span>}</> : portal ? 'Your search numbers show here once we’ve connected Search Console and Google Analytics.' : <>Not connected.{can(me, 'analytics', 'edit') && <> <Link href={`/agency/clients/${slug}/connections`} className="text-orange-soft">Connect Search Console, GA4 and AIclicks</Link></>}</>}</p>
        </div>
        <div className="grid justify-items-end gap-2">
          <nav className="chips justify-end" aria-label="Period">{OPTIONS.map(([k, l]) => <Link key={k} href={q({ ...per, key: k, monthly: k === 'm' || k === 'my' })} aria-current={per.key === k ? 'page' : undefined}>{l}</Link>)}</nav>
          <div className="flex items-center gap-3">
            {per.monthly && <MonthStep month={per.month} href={(x) => q({ ...per, month: x })} max={thisMonth()} />}
            <span className="sm">{per.label}</span>
          </div>
        </div>
      </div>
      <div className="stats grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((t) => <div key={t.l} className="stat"><span>{t.l}</span><b>{t.v == null ? '—' : t.f(t.v)}</b><small>{t.v != null && t.p != null ? <>vs before <Change value={t.lower ? t.v - t.p : pct(t.v, t.p)} unit={t.lower ? '' : '%'} digits={t.lower ? 1 : 0} invert={t.lower} /></> : 'No earlier numbers'}</small></div>)}
      </div>
      {client.gbpLocations.length > 0 && <section className="panel mb-4">
        <h2>Google Business Profile</h2>
        <div className="stats grid-cols-2 md:grid-cols-4">
          {gbpTiles.map((t) => <div key={t.k} className="stat"><span>{t.l}</span><b>{t.v == null ? '—' : compact(t.v)}</b><small>{t.v != null && t.p != null ? <>vs before <Change value={pct(t.v, t.p)} unit="%" digits={0} /></> : 'No earlier numbers'}</small></div>)}
        </div>
        {gbpLocs.length ? <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>Location</th><th className="num">Rating</th><th className="num">Reviews</th></tr></thead>
          <tbody>{gbpLocs.map((l) => <tr key={l.location}><td><b>{l.title || l.location}</b>{l.address && <span className="sm"> · {l.address}</span>}</td><td className="num">{l.rating != null ? `${l.rating.toFixed(1)} ★` : '—'}</td><td className="num">{l.reviewCount?.toLocaleString('en-CA') ?? '—'}</td></tr>)}</tbody>
        </table></div> : <p className="text-muted">{portal ? 'Your Business Profile numbers show here after the next update.' : 'Linked. Numbers arrive with the next nightly pull.'}</p>}
      </section>}
      <section className="panel mb-4"><h2>Clicks from Google per day</h2><DailyChart label="Clicks" points={cur.daily} /></section>
      <section className="panel">
        <h2>Top pages</h2>
        {pages.length ? <div className="overflow-x-auto"><table className="table">
          <thead><tr><th>Page</th><th>Deliverable</th><th className="num">Clicks</th><th className="num">Times shown</th><th className="num">Avg position</th></tr></thead>
          <tbody>{pages.map((p) => { const it = byKey.get(p.pageKey)
            return <tr key={p.pageKey}><td className="max-w-md truncate"><a href={p.page} target="_blank" rel="noopener noreferrer" className="text-orange-soft">{p.pageKey.replace(/^[^/]+/, '') || '/'}</a></td><td>{it ? <Link href={portal ? `/portal/${slug}/items/${it.id}` : `/seo/items/${it.id}`} className="no-underline hover:underline">{itemName(it)} <span className="sm">· {typeOne(client, it.kind)}</span></Link> : <span className="sm">—</span>}</td><td className="num">{p.clicks.toLocaleString('en-CA')}</td><td className="num">{p.impressions.toLocaleString('en-CA')}</td><td className="num">{p.position?.toFixed(1) ?? '—'}</td></tr> })}</tbody>
        </table></div> : <p className="text-muted">No page numbers yet.</p>}
        {pages[0]?.periodStart && <p className="sm mt-2">Search Console, {shortDay(pages[0].periodStart)} to {shortDay(pages[0].periodEnd)}.</p>}
      </section>
    </>
  )
}
