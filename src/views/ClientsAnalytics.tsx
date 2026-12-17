import Link from 'next/link'
import { and, gte, inArray, lte } from 'drizzle-orm'
import { db } from '@/db'
import { analyticsDaily, type clients } from '@/db/schema'
import { compact, pct, ago } from '@/lib/format'
import { PERIODS, periodQuery, totals, type Period } from '@/lib/periods'
import { pullAnalytics } from '@/actions/analytics'
import { ClientLogo } from '@/components/ClientLogo'
import { Change } from '@/components/Stat'
import { Submit } from '@/components/Buttons'
import { requirePage, can } from '@/lib/perm'

type Client = typeof clients.$inferSelect

// SEO Hub → Clients, Analytics view: each client's search numbers for a period, against the period it's compared with
export async function ClientsAnalytics({ list, per }: { list: Client[]; per: Period }) {
  const pull = can(await requirePage('analytics'), 'analytics', 'edit')
  const from = [per.cur.start, per.prev.start].sort()[0]
  const rows = list.length ? await db.select().from(analyticsDaily).where(and(inArray(analyticsDaily.clientId, list.map((c) => c.id)), gte(analyticsDaily.day, from), lte(analyticsDaily.day, per.cur.end))) : []
  const here = `/seo${periodQuery(per, { view: 'analytics' })}`
  return (
    <>
      <div className="mb-5">
        <nav className="chips" aria-label="Period">
          {PERIODS.map(([k, l]) => <Link key={k} href={`/seo${periodQuery({ ...per, key: k, monthly: k === 'm' || k === 'my' }, { view: 'analytics' })}`} aria-current={per.key === k ? 'page' : undefined}>{l}</Link>)}
        </nav>
        <p className="sm mt-2">{per.label}</p>
      </div>
      {list.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => <Card key={c.id} c={c} per={per} rows={rows.filter((r) => r.clientId === c.id)} back={here} pull={pull} />)}
        </div>
      ) : <p className="panel text-center text-muted">No SEO clients yet. Give a client SEO deliverables in the Agency Hub (Settings).</p>}
    </>
  )
}

// pull = Analytics: Edit (link accounts, pull now)
function Card({ c, per, rows, back, pull }: { c: Client; per: Period; rows: (typeof analyticsDaily.$inferSelect)[]; back: string; pull: boolean }) {
  const href = `/seo/clients/${c.slug}/analytics${periodQuery(per)}`
  const linked = [c.gscSite, c.ga4Property, c.aiclicksDomain].filter(Boolean).length
  const cur = totals(rows, per.cur), prev = totals(rows, per.prev)
  const hasNumbers = [cur.clicks, cur.impressions, cur.sessions, cur.leads, cur.ai].some((v) => v != null)
  const line = (label: string, value: string, change: React.ReactNode) => (
    <li className="flex items-baseline justify-between gap-3 border-t border-line py-1.5 text-[13px]"><span className="text-muted">{label}</span><span className="tabular-nums"><b>{value}</b>{change}</span></li>
  )
  return (
    <article className="panel relative grid content-start gap-4 hover:ring-1 hover:ring-orange">
      <header className="flex items-center gap-3">
        <ClientLogo client={c} size={40} />
        <Link href={href} className="min-w-0 flex-1 truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>
        {c.analyticsError
          ? <span className="relative z-10 cursor-help text-xs font-semibold text-red" title={c.analyticsError}>Sync problem</span>
          : <span className="text-xs text-muted">{linked} of 3 connected</span>}
      </header>

      {!linked ? (
        <div className="grid gap-2">
          <p className="m-0 text-sm text-muted">No analytics connected</p>
          {pull && <Link href={`/agency/clients/${c.slug}/connections`} className="relative z-10 w-fit text-sm text-orange-soft">Connect →</Link>}
        </div>
      ) : !hasNumbers ? (
        <div className="grid gap-2">
          <p className="m-0 text-sm text-muted">Connected · {c.analyticsSyncedAt ? `no numbers came back (last pull ${ago(c.analyticsSyncedAt)})` : 'waiting for the first pull'}</p>
          {pull && <form action={pullAnalytics.bind(null, c.id, back)} className="relative z-10"><Submit className="btn btn-sm">Pull now</Submit></form>}
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[.08em] text-muted">Clicks from Google</div>
              <b className="font-display text-[34px] leading-none font-normal">{compact(cur.clicks)}</b>
              <Change value={pct(cur.clicks, prev.clicks)} />
            </div>
            <Spark points={cur.daily.map((d) => d[1])} />
          </div>
          <ul className="m-0 grid list-none p-0">
            {line('Times shown', compact(cur.impressions), <Change value={pct(cur.impressions, prev.impressions)} />)}
            {line('Avg position', cur.position == null ? '—' : cur.position.toFixed(1), <Change value={cur.position != null && prev.position != null ? cur.position - prev.position : null} unit="" digits={1} invert />)}
            {line('Visits from search', compact(cur.sessions), <Change value={pct(cur.sessions, prev.sessions)} />)}
            {line('Leads from search', compact(cur.leads), <Change value={pct(cur.leads, prev.leads)} />)}
            {line('AI visibility', cur.ai == null ? '—' : `${cur.ai.toFixed(1)}%`, <Change value={cur.ai != null && prev.ai != null ? cur.ai - prev.ai : null} unit=" pts" digits={1} />)}
          </ul>
        </>
      )}
    </article>
  )
}

// a small clicks-per-day line
function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null
  const W = 120, H = 36, max = Math.max(...points, 1)
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - (v / max) * (H - 4)).toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-30 flex-none" preserveAspectRatio="none" aria-hidden>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill="var(--color-orange)" opacity={0.12} />
      <path d={d} fill="none" stroke="var(--color-orange)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}
