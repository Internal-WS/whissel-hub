// The monthly SEO report as the client reads it and QA checks it: the month's numbers against the month before (saved
// when the report was started or refreshed, so they don't move under QA), the work that went live, and the commentary.
// Shared by the team's report page and the portal.
import type { ReportFigures } from '@/db/schema'
import { KIND_LABEL } from '@/lib/format'
import { addMonths, monthLabel, when } from '@/lib/seo'
import { Markdown } from './Markdown'
import { Change } from './Stat'

type Tile = { l: string; v: number | null | undefined; p: number | null | undefined; digits?: number; lower?: boolean; pts?: boolean; unit?: string }
const fmt = (v: number, digits = 0, unit = '') => `${v.toLocaleString('en-CA', { maximumFractionDigits: digits, minimumFractionDigits: digits })}${unit}`
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
const daysIn = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()

function Tiles({ tiles, prevLabel }: { tiles: Tile[]; prevLabel: string }) {
  return (
    <div className="stats grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => (
        <div key={t.l} className="stat">
          <span>{t.l}</span>
          <b>{t.v == null ? '—' : fmt(t.v, t.digits, t.unit)}</b>
          <small>{t.v != null && t.p != null ? <>vs {prevLabel} <Change value={t.pts || t.lower ? t.v - t.p : pct(t.v, t.p)} unit={t.pts ? ' pts' : t.lower ? '' : '%'} digits={t.pts || t.lower ? 1 : 0} invert={t.lower} /></> : t.v == null ? 'No data' : `No ${prevLabel} numbers`}</small>
        </div>
      ))}
    </div>
  )
}

export function ReportView({ figures, commentary, month, client }: { figures: ReportFigures; commentary: string; month: string; client: string }) {
  const s = figures.search, sp = figures.searchPrev, g = figures.gbp, gp = figures.gbpPrev, live = figures.live ?? []
  const prev = monthLabel(addMonths(month, -1)).split(' ')[0], days = daysIn(month)
  const search: Tile[] = [
    { l: 'Clicks from Google', v: s?.days ? s.clicks : null, p: sp?.days ? sp.clicks : null },
    { l: 'Times shown', v: s?.days ? s.impressions : null, p: sp?.days ? sp.impressions : null },
    { l: 'Avg position', v: s?.position, p: sp?.position, digits: 1, lower: true },
    { l: 'Visits from search', v: s?.sessions, p: sp?.sessions },
    { l: 'Key events', v: s?.keyEvents, p: sp?.keyEvents, digits: s?.keyEvents != null && s.keyEvents % 1 ? 1 : 0 },
    { l: 'AI visibility', v: s?.aiVisibility, p: sp?.aiVisibility, digits: 1, pts: true, unit: '%' },
  ].filter((t) => t.l !== 'AI visibility' || t.v != null)
  const gbp: Tile[] = g ? [
    { l: 'Profile views', v: g.views, p: gp?.views }, { l: 'Calls', v: g.calls, p: gp?.calls },
    { l: 'Directions', v: g.directions, p: gp?.directions }, { l: 'Website clicks', v: g.websiteClicks, p: gp?.websiteClicks },
  ] : []
  const short = [s && s.days < days && s.days > 0 && `Search Console has ${s.days} of ${days} days`, s && s.sessions != null && s.sessionDays < days && `Google Analytics has ${s.sessionDays} of ${days} days`, g && g.days < days && `Business Profile has ${g.days} of ${days} days`].filter(Boolean)
  return (
    <div className="grid gap-4">
      <section className="panel">
        <h2>Search</h2>
        <Tiles tiles={search} prevLabel={prev} />
        <p className="sm m-0">Clicks, times shown and position are from Google Search Console; visits and key events from Google Analytics (organic search){search.some((t) => t.l === 'AI visibility') ? '; AI visibility from AIclicks' : ''}.{short.length ? ` ${short.join(', ')} so far.` : ''}</p>
      </section>
      {gbp.length > 0 && (
        <section className="panel">
          <h2>Google Business Profile</h2>
          <div className="stats grid-cols-2 md:grid-cols-4">
            {gbp.map((t) => <div key={t.l} className="stat"><span>{t.l}</span><b>{fmt(t.v ?? 0)}</b><small>{t.p != null ? <>vs {prev} <Change value={pct(t.v ?? 0, t.p)} unit="%" digits={0} /></> : `No ${prev} numbers`}</small></div>)}
          </div>
        </section>
      )}
      <section className="panel">
        <h2>Work that went live in {monthLabel(month)}</h2>
        {live.length ? (
          <ul className="m-0 grid gap-1.5 p-0">
            {live.map((i, n) => <li key={n} className="flex list-none flex-wrap items-baseline gap-x-2"><span className="pill px-1.5 py-0">{KIND_LABEL[i.kind] ?? i.kind}</span>{i.url && /^https?:\/\//i.test(i.url) ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="text-orange-soft">{i.name}</a> : <span>{i.name}</span>}</li>)}
          </ul>
        ) : <p className="text-muted m-0">Nothing went live this month.</p>}
      </section>
      <section className="panel">
        <h2>What it means for {client}</h2>
        {commentary.trim() ? <Markdown text={commentary} className="article article-strategy" /> : <p className="text-muted m-0">No commentary yet.</p>}
      </section>
      {figures.madeAt && <p className="sm m-0">Numbers as of {when(new Date(figures.madeAt))}.</p>}
    </div>
  )
}
