import Link from 'next/link'
import { seoClients } from '@/lib/seoData'
import { adPerformance } from '@/lib/adsData'
import { requirePage, can } from '@/lib/perm'
import { compact, money, pct, shortDay, shortUrl } from '@/lib/format'
import { PageHead } from '@/components/PageHead'
import { ClientLogo } from '@/components/ClientLogo'
import { Change } from '@/components/Stat'
import { SpendBars, PlatformChip } from '@/components/ads'

const PERIODS = [7, 28, 90]

export default async function MarketingClients({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const d = Number((await searchParams).d), days = PERIODS.includes(d) ? d : 28
  const me = await requirePage('marketing')
  const [{ clients, hidden }, perf] = await Promise.all([seoClients({ hub: 'marketing' }), adPerformance(days)])
  const all = clients.map((c) => perf.get(c.id)).filter((x) => !!x)
  const tot = (f: (p: NonNullable<(typeof all)[number]>) => number) => all.reduce((a, p) => a + f(p), 0)
  const cur = all[0]?.currency ?? 'CAD', withValue = all.filter((p) => p.value > 0)
  return (
    <>
      <PageHead title="Clients" note={hidden ? <Link href="/agency/onboarding" className="-mt-3 mb-4 inline-block text-[13px] text-muted no-underline hover:text-orange-soft">{hidden} client{hidden === 1 ? ' is' : 's are'} onboarding and hidden here · see Onboarding →</Link> : null}>
        {can(me, 'clients', 'edit') && <Link href="/agency/clients/new" className="btn btn-primary">+ Add client</Link>}
        <nav className="chips" aria-label="Period">{PERIODS.map((p) => <Link key={p} href={p === 28 ? '/marketing' : `/marketing?d=${p}`} aria-current={p === days ? 'page' : undefined}>{p} days</Link>)}</nav>
      </PageHead>
      {all.length > 0 && (
        <div className="stats grid-cols-2 lg:grid-cols-4">
          <div className="stat"><span>Ads running</span><b>{tot((p) => p.activeAds)}</b><small>{all.length} client{all.length === 1 ? '' : 's'} advertising</small></div>
          <div className="stat"><span>Daily spend</span><b>{money(tot((p) => p.avgDaily7), cur)}</b><small>7-day average, all clients</small></div>
          <div className="stat"><span>Spend · {days} days</span><b>{money(tot((p) => p.spend), cur)}</b><small>{compact(tot((p) => p.conversions))} conversions</small></div>
          <div className="stat"><span>Return on ad spend</span><b>{withValue.length ? `${(withValue.reduce((a, p) => a + p.value, 0) / withValue.reduce((a, p) => a + p.spend, 0)).toFixed(2)}×` : '—'}</b><small>Clients that track sales value</small></div>
        </div>
      )}
      {clients.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => {
            const A = perf.get(c.id), linked = [c.googleAdsCustomer && 'google', c.metaAdAccount && 'meta', c.tiktokAdvertiserId && 'tiktok'].filter(Boolean) as string[]
            const plats = [...new Set([...linked, ...Object.keys(A?.platforms ?? {})])], href = `/marketing/clients/${c.slug}`
            return (
              <article key={c.id} className="panel relative grid content-start gap-4 hover:ring-1 hover:ring-orange">
                <header className="flex items-center gap-3"><ClientLogo client={c} size={40} /><div className="grid min-w-0"><Link href={href} className="truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>{c.website && <span className="truncate text-xs text-muted">{shortUrl(c.website)}</span>}</div></header>
                <div className="flex flex-wrap gap-1.5">{plats.length ? plats.map((p) => { const P = A?.platforms[p]; return <PlatformChip key={p} platform={p} ads={P?.activeAds} on={(P?.activeAds ?? 0) > 0 || (P?.spend ?? 0) > 0} /> }) : <span className="sm">No ad accounts linked{can(me, 'clients', 'edit') && <> · <Link href={`/agency/clients/${c.slug}/settings`} className="relative z-10 text-orange-soft">Add them in Settings</Link></>}</span>}</div>
                {A ? (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg bg-[#1b1b1b] px-3 py-2.5"><div className="text-[10.5px] font-bold uppercase tracking-[.08em] text-muted">Ads running</div><b className="font-display text-[28px] font-normal">{A.activeAds}</b></div>
                      {A.roas != null
                        ? <div className="rounded-lg bg-[#1b1b1b] px-3 py-2.5"><div className="text-[10.5px] font-bold uppercase tracking-[.08em] text-muted">Return</div><b className="font-display text-[28px] font-normal">{A.roas.toFixed(2)}×</b></div>
                        : <div className="rounded-lg bg-[#1b1b1b] px-3 py-2.5"><div className="text-[10.5px] font-bold uppercase tracking-[.08em] text-muted">Cost per lead</div><b className="font-display text-[28px] font-normal">{A.cpa != null ? money(A.cpa, A.currency) : '—'}</b>{A.cpa != null && A.prevCpa != null && <Change value={pct(A.cpa, A.prevCpa)} invert />}</div>}
                      <div className="rounded-lg bg-[#1b1b1b] px-3 py-2.5"><div className="text-[10.5px] font-bold uppercase tracking-[.08em] text-muted">Daily spend</div><b className="font-display text-[28px] font-normal">{money(A.avgDaily7, A.currency)}</b></div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex justify-between text-sm"><span className="text-[11px] font-bold uppercase tracking-[.08em] text-muted">Spend · last {days} days</span><span><b>{money(A.spend, A.currency)}</b><Change value={pct(A.spend, A.prevSpend)} /></span></div>
                      <SpendBars daily={A.daily} currency={A.currency} />
                      {A.through && <p className="mt-1 text-[11px] text-muted">{money(A.spendLast, A.currency)} on {shortDay(A.through)}</p>}
                    </div>
                  </>
                ) : <p className="rounded-lg bg-[#1b1b1b] px-3 py-3 text-sm text-muted">{linked.length ? 'Ad accounts linked. Numbers arrive after the next sync.' : 'No ad numbers yet.'}</p>}
              </article>
            )
          })}
        </div>
      ) : <p className="panel text-center text-muted">No Marketing Hub clients yet. Give a client marketing deliverables in the Agency Hub (Settings).</p>}
    </>
  )
}
