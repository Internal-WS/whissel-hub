import Link from 'next/link'
import { and, gte, inArray, lte } from 'drizzle-orm'
import { db } from '@/db'
import { analyticsDaily, seoMonthly, GSC_BANDS, type AiMonth, type GscMonth, type clients } from '@/db/schema'
import { compact, pct, ago } from '@/lib/format'
import { PERIODS, periodQuery, totals, type Period } from '@/lib/periods'
import { thisMonth } from '@/lib/seo'
import { BAND_COLORS, BAND_LABEL } from '@/lib/bands'
import { pullAnalytics } from '@/actions/analytics'
import { ClientLogo } from '@/components/ClientLogo'
import { Change } from '@/components/Stat'
import { Submit } from '@/components/Buttons'
import { requirePage, can } from '@/lib/perm'

type Client = typeof clients.$inferSelect
type Ranks = { month: string; data: GscMonth }[] // a client's monthly keyword counts by position, oldest first

// SEO Hub → Clients, Analytics view: each client's search numbers for a period, against the period it's compared with
export async function ClientsAnalytics({ list, per }: { list: Client[]; per: Period }) {
  const pull = can(await requirePage('analytics'), 'analytics', 'edit')
  const from = [per.cur.start, per.prev.start].sort()[0]
  const rows = list.length ? await db.select().from(analyticsDaily).where(and(inArray(analyticsDaily.clientId, list.map((c) => c.id)), gte(analyticsDaily.day, from), lte(analyticsDaily.day, per.cur.end))) : []
  // keyword rankings: the monthly Search Console counts by position (the nightly pull, src/jobs/seoMonth.ts), 13 months back
  const since = `${+thisMonth().slice(0, 4) - 1}${thisMonth().slice(4)}`
  const months = list.length ? await db.select({ clientId: seoMonthly.clientId, month: seoMonthly.month, source: seoMonthly.source, data: seoMonthly.data }).from(seoMonthly)
    .where(and(inArray(seoMonthly.clientId, list.map((c) => c.id)), inArray(seoMonthly.source, ['gsc', 'ai']), gte(seoMonthly.month, since))) : []
  const ranksOf = (id: string): Ranks => months.filter((r) => r.clientId === id && r.source === 'gsc' && (r.data as GscMonth).bands)
    .map((r) => ({ month: r.month, data: r.data as GscMonth })).sort((a, b) => a.month.localeCompare(b.month))
  // AI citations (pnpm jobs:ai, DataForSEO): the latest check and the one before it
  const aiOf = (id: string) => months.filter((r) => r.clientId === id && r.source === 'ai').sort((a, b) => a.month.localeCompare(b.month)).map((r) => r.data as AiMonth)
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
          {list.map((c) => <Card key={c.id} c={c} per={per} rows={rows.filter((r) => r.clientId === c.id)} ranks={ranksOf(c.id)} ai={aiOf(c.id)} back={here} pull={pull} />)}
        </div>
      ) : <p className="panel text-center text-muted">No SEO clients yet. Give a client SEO deliverables in the Agency Hub (Settings).</p>}
    </>
  )
}

// pull = Analytics: Edit (link accounts, pull now)
function Card({ c, per, rows, ranks, ai, back, pull }: { c: Client; per: Period; rows: (typeof analyticsDaily.$inferSelect)[]; ranks: Ranks; ai: AiMonth[]; back: string; pull: boolean }) {
  const href = `/seo/clients/${c.slug}/analytics${periodQuery(per)}`
  const linked = [c.gscSite, c.ga4Property].filter(Boolean).length
  const cur = totals(rows, per.cur), prev = totals(rows, per.prev)
  // The headline is a whole month (the one picked, or the last finished one): a month still under way would always look like a drop.
  const upTo = per.monthly && per.month < thisMonth() ? per.month : thisMonth()
  const shown = ranks.filter((r) => r.month < upTo || (r.month === upTo && upTo !== thisMonth()))
  const kwNow = shown.at(-1), kwBefore = shown.at(-2), aiNow = ai.at(-1), aiBefore = ai.at(-2)
  const hasNumbers = [cur.clicks, cur.impressions, cur.sessions, cur.leads].some((v) => v != null) || !!kwNow
  // a box like the status boxes on the Deliverables view, three to a row
  const line = (label: string, value: string, change: React.ReactNode, title?: string) => (
    <li title={title} className="grid justify-items-center rounded-md border border-line bg-[#1b1b1b] px-1 py-1.5 text-center"><span className="tabular-nums text-[13px]"><b>{value}</b>{change}</span><span className="truncate text-[11px] text-muted">{label}</span></li>
  )
  return (
    <article className="panel relative grid content-start gap-4 hover:ring-1 hover:ring-orange">
      <header className="flex items-center gap-3">
        <ClientLogo client={c} size={40} />
        <Link href={href} className="min-w-0 flex-1 truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>
        {c.analyticsError
          ? <span className="relative z-10 cursor-help text-xs font-semibold text-red" title={c.analyticsError}>Sync problem</span>
          : <span className="text-xs text-muted">{linked} of 2 connected</span>}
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
          <div className="grid gap-3 rounded-md border border-line bg-[#1b1b1b] px-4 py-3.5">
            <Bands months={shown.slice(-12)} />
            <div className="flex items-baseline gap-2">
              <b className="font-display text-[28px] leading-none font-normal">{kwNow ? kwNow.data.queries.toLocaleString('en-CA') : '—'}</b>
              {kwNow && kwBefore && <Change value={pct(kwNow.data.queries, kwBefore.data.queries)} />}
              <span className="ml-auto text-[11px] font-bold uppercase tracking-[.08em] text-muted">Organic keywords</span>
            </div>
          </div>
          <ul className="m-0 grid list-none grid-cols-3 gap-1.5 p-0">
            {line('Clicks from Google', compact(cur.clicks), <Change value={pct(cur.clicks, prev.clicks)} />)}
            {line('Times shown', compact(cur.impressions), <Change value={pct(cur.impressions, prev.impressions)} />)}
            {line('Avg position', cur.position == null ? '—' : cur.position.toFixed(1), <Change value={cur.position != null && prev.position != null ? cur.position - prev.position : null} unit="" digits={1} invert />)}
            {line('Visits from search', compact(cur.sessions), <Change value={pct(cur.sessions, prev.sessions)} />)}
            {line('Leads from search', compact(cur.leads), <Change value={pct(cur.leads, prev.leads)} />)}
            {line('AI citations', aiNow ? compact(aiNow.citations) : '—', aiNow && aiBefore ? <Change value={pct(aiNow.citations, aiBefore.citations)} /> : null,
              aiNow ? `Times ChatGPT (${aiNow.platforms.chatGpt.toLocaleString('en-CA')}) and Google's AI Overviews (${aiNow.platforms.google.toLocaleString('en-CA')}) cite ${aiNow.domain} as a source. DataForSEO, checked ${aiNow.checkedAt.slice(0, 10)}.` : 'Not checked yet (pnpm jobs:ai)')}
          </ul>
        </>
      )}
    </article>
  )
}

const monthShort = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', year: 'numeric' })

// small stacked bars: each month's organic keywords by position, top positions on top; hover a bar for its numbers
function Bands({ months: all }: { months: Ranks }) {
  // start at the first month with any keywords, so a site that was connected recently doesn't show a run of empty months
  const first = all.findIndex((m) => GSC_BANDS.some((b) => (m.data.bands[b] ?? 0) > 0)), months = first < 0 ? [] : all.slice(first)
  if (!months.length) return <div className="h-24" aria-hidden />
  // always 12 slots, newest on the right, so every card's bars are the same width
  const W = 320, H = 96, gap = 4, slots = 12, bw = (W - gap * (slots - 1)) / slots, start = slots - months.length
  const max = Math.max(...months.map((m) => GSC_BANDS.reduce((a, b) => a + (m.data.bands[b] ?? 0), 0)), 1)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="relative z-10 block h-24 w-full" preserveAspectRatio="none" role="img" aria-label={`Organic keywords by position, ${monthShort(months[0].month)} to ${monthShort(months.at(-1)!.month)}`}>
      {months.map((m, i) => {
        const x = (start + i) * (bw + gap), last = i === months.length - 1
        let y = H
        return (
          <g key={m.month} opacity={last ? 1 : 0.55}>
            <title>{`${monthShort(m.month)}: ${m.data.queries.toLocaleString('en-CA')} keywords\n${GSC_BANDS.map((b, k) => `${BAND_LABEL[k]}: ${(m.data.bands[b] ?? 0).toLocaleString('en-CA')}`).join('\n')}`}</title>
            {[...GSC_BANDS].reverse().map((b) => { // bottom of the bar is 51–100, the top is 1–3
              const k = GSC_BANDS.indexOf(b), h = ((m.data.bands[b] ?? 0) / max) * (H - 2)
              y -= h
              return h > 0 ? <rect key={b} x={x} y={y} width={bw} height={Math.max(h - 0.5, 0.5)} fill={BAND_COLORS[k]} /> : null
            })}
            <rect x={x} y={0} width={bw} height={H} fill="transparent" />
          </g>
        )
      })}
    </svg>
  )
}
