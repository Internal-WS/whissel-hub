// The monthly SEO report as the client reads it and QA checks it. Shared by the team's report page and the portal.
// The numbers are the month's against the month before, saved when the report was started or refreshed (so they don't
// move under QA): Google Search Console, Google Analytics, Google Business Profile and the work that went live. The team
// writes the overview at the top, a note under each section and the next steps; with `edit` those are text boxes inside
// the team page's save form.
import type { ReactNode } from 'react'
import { GSC_BANDS, type Ga4Month, type GbpKeyword, type GbpTotals, type ReportFigures, type ReportNotes } from '@/db/schema'
import { KIND_LABEL } from '@/lib/format'
import { addMonths, monthLabel, when } from '@/lib/seo'
import { Markdown } from './Markdown'
import { Change } from './Stat'
import { BAND_COLORS, BAND_LABEL, BandHistory, RankBars } from './ReportCharts'
import { PanelTabs } from './PanelTabs'

const n0 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 0 })
const n1 = (v: number) => v.toLocaleString('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : null)
const rate = (a: number, b: number) => (b ? a / b : null)
const dur = (s: number) => { const m = Math.floor(s / 60), r = Math.round(s % 60); return m ? `${m}m ${String(r).padStart(2, '0')}s` : `${r}s` }
const daysIn = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()
const pathOf = (u: string) => { try { return decodeURI(new URL(u).pathname) || '/' } catch { return u } }
const eventName = (s: string) => (/^[a-z0-9_]+$/.test(s) ? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ') : s)
const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')

// a tile: the number, last month's, and the change. count: % change; share: a 0–1 rate shown as %, change in points;
// pos: average position (lower is better); time: seconds
type Tile = { label: string; v: number | null | undefined; p: number | null | undefined; as?: 'count' | 'share' | 'pos' | 'time'; dp?: number }
const show = (v: number, as: Tile['as'], dp = 0) => (as === 'share' ? `${(v * 100).toFixed(dp)}%` : as === 'pos' ? n1(v) : as === 'time' ? dur(v) : n0(v))
function Tiles({ tiles, prev, cols = 'md:grid-cols-4' }: { tiles: Tile[]; prev: string; cols?: string }) {
  return (
    <div className={`stats stats-report m-0 grid-cols-2 ${cols}`}>
      {tiles.map((t) => {
        const as = t.as ?? 'count'
        const change = t.v == null || t.p == null ? null : as === 'share' ? (t.v - t.p) * 100 : as === 'pos' ? t.v - t.p : pct(t.v, t.p)
        return (
          <div key={t.label} className="stat">
            <span>{t.label}</span>
            <b>{t.v == null ? '—' : show(t.v, as, t.dp)}</b>
            <small>{t.v == null ? 'No numbers' : t.p == null ? `No ${prev} numbers` : <>{prev}: {show(t.p, as, t.dp)}<Change value={change} unit={as === 'share' ? ' pts' : as === 'pos' ? '' : '%'} digits={as === 'count' || as === 'time' ? 0 : 1} invert={as === 'pos'} /></>}</small>
          </div>
        )
      })}
    </div>
  )
}

function Section({ id, title, source, children }: { id: string; title: string; source: string; children: ReactNode }) {
  return (
    <section id={id} className="panel grid scroll-mt-4 gap-5">
      <div><h2 className="m-0">{title}</h2><p className="sm m-0">{source}</p></div>
      {children}
    </section>
  )
}
function Block({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return <div className="min-w-0"><h3 className="m-0 mb-1 text-lg">{title}</h3>{sub && <p className="sm m-0 mb-3">{sub}</p>}{children}</div>
}
function Table({ head, rows, empty = 'Nothing this month.' }: { head: (string | [string, 'num'])[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="sm m-0">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead><tr>{head.map((h) => (Array.isArray(h) ? <th key={h[0]} className="num">{h[0]}</th> : <th key={h}>{h}</th>))}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={Array.isArray(head[k]) ? 'num' : undefined}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}
// what the team wrote under a section: a text box while it's being written, then Markdown (left out when there's none)
function Note({ name, text, edit, label, rows = 4, hint }: { name: string; text: string; edit?: boolean; label: string; rows?: number; hint: string }) {
  if (edit) return <label className="grid gap-1.5"><span className="boxh m-0">{label}</span><textarea name={name} rows={rows} defaultValue={text} maxLength={20000} placeholder={hint} className="font-mono text-[14px]" /></label>
  return text.trim() ? <div className="report-note"><div className="boxh">{label}</div><Markdown text={text} className="article article-strategy" /></div> : null
}
// one profile's numbers (or all of them together): the tiles, where it was seen, and the keywords it showed up for
function Profile({ gbp, bp, keywords, prev }: { gbp: GbpTotals; bp?: GbpTotals; keywords?: GbpKeyword[]; prev: string }) {
  const views = [{ label: 'Google Search on phones', value: gbp.searchMobile }, { label: 'Google Search on computers', value: gbp.searchDesktop }, { label: 'Google Maps on phones', value: gbp.mapsMobile }, { label: 'Google Maps on computers', value: gbp.mapsDesktop }].sort((a, b) => b.value - a.value)
  const bookings = !!(gbp.bookings || bp?.bookings)
  return (
    <>
      <Tiles prev={prev} cols={bookings ? 'md:grid-cols-5' : 'md:grid-cols-4'} tiles={[
        { label: 'Profile views', v: gbp.views, p: bp?.views },
        { label: 'Calls', v: gbp.calls, p: bp?.calls },
        { label: 'Direction requests', v: gbp.directions, p: bp?.directions },
        { label: 'Website clicks', v: gbp.websiteClicks, p: bp?.websiteClicks },
        ...(bookings ? [{ label: 'Bookings', v: gbp.bookings, p: bp?.bookings }] : []),
      ]} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Block title="Where people saw the profile"><RankBars label="Profile views by where they happened" rows={views} /></Block>
        <Block title="Keywords people searched" sub="The keywords the profile showed up for. Google gives an exact count from 15 up.">
          <Table head={['Keyword', ['Times shown', 'num']]} empty="Google hasn’t given the keywords for this month yet."
            rows={(keywords ?? []).map((k) => [k.keyword, k.under ? `Fewer than ${k.under}` : n0(k.impressions)])} />
        </Block>
      </div>
    </>
  )
}

const soFar = (month: string, days: number | undefined) => (days != null && days < daysIn(month) ? <p className="note-warn m-0">The month isn’t over: these numbers are {monthLabel(month).split(' ')[0]} 1 to {days}.</p> : null)

export function ReportView({ figures: f, commentary, notes = {}, month, client, edit }: { figures: ReportFigures; commentary: string; notes?: ReportNotes; month: string; client: string; edit?: boolean }) {
  const prev = monthLabel(addMonths(month, -1)).split(' ')[0]
  const gsc = f.gsc, gp = f.gscPrev, ga = f.ga4, gap = f.ga4Prev, gbp = f.gbp, bp = f.gbpPrev, live = f.live ?? []
  const organic = (m?: Ga4Month) => m?.channels.find((c) => c.name === 'Organic Search')
  const actions = (b?: GbpTotals) => (b ? b.calls + b.directions + b.websiteClicks : null)
  const glance: Tile[] = [
    { label: 'Clicks from Google', v: gsc?.totals.clicks, p: gp?.totals.clicks },
    { label: 'Visits from Google search', v: ga ? organic(ga)?.sessions ?? 0 : null, p: gap ? organic(gap)?.sessions ?? 0 : null },
    { label: 'Key events from search', v: ga ? organic(ga)?.keyEvents ?? 0 : null, p: gap ? organic(gap)?.keyEvents ?? 0 : null },
    gbp ? { label: 'Profile calls, directions and clicks', v: actions(gbp), p: actions(bp) } : { label: 'Average position', v: gsc?.totals.position, p: gp?.totals.position, as: 'pos' },
  ]
  const history = (f.gscHistory ?? []).map((h) => ({ month: h.month, counts: GSC_BANDS.map((b) => h.bands[b] ?? 0) }))
  const aiBefore = (name: string) => gap?.ai.find((a) => a.source === name)?.sessions
  const channels = ga ? [...ga.channels.slice(0, 7).map((c) => ({ label: c.name, value: c.sessions })), ...(ga.channels.length > 7 ? [{ label: 'Everything else', value: ga.channels.slice(7).reduce((a, c) => a + c.sessions, 0) }] : [])] : []

  return (
    <div className="grid gap-4">
      <Section id="overview" title="Overview" source={`${monthLabel(month)} compared with ${monthLabel(addMonths(month, -1))}`}>
        <Tiles tiles={glance} prev={prev} />
        {edit ? <Note name="commentary" text={commentary} edit label="The overview" rows={10} hint={`What happened in ${monthLabel(month)} and what it means for ${client}. Markdown: ## for headings, - for lists, **bold**.`} />
          : commentary.trim() ? <Markdown text={commentary} className="article article-strategy" /> : <p className="text-muted m-0">No overview yet.</p>}
      </Section>

      {gsc ? (
        <Section id="search" title="Google Search" source="From Google Search Console: how often the site showed up on Google, and how often people clicked through.">
          {soFar(month, gsc.days)}
          <Tiles prev={prev} cols="md:grid-cols-5" tiles={[
            { label: 'Clicks', v: gsc.totals.clicks, p: gp?.totals.clicks },
            { label: 'Times shown', v: gsc.totals.impressions, p: gp?.totals.impressions },
            { label: 'Click rate', v: rate(gsc.totals.clicks, gsc.totals.impressions), p: gp ? rate(gp.totals.clicks, gp.totals.impressions) : null, as: 'share', dp: 1 },
            { label: 'Average position', v: gsc.totals.position, p: gp?.totals.position, as: 'pos' },
            { label: 'Organic keywords', v: gsc.queries, p: gp?.queries },
          ]} />
          <Block title="Organic keywords by position" sub="How many organic keywords the site showed up for at least 10 times in the month, by its average position on Google. 1 to 3 is the top of the first page; 4 to 10 is the rest of it.">
            <div className="stats stats-report m-0 mb-4 grid-cols-2 md:grid-cols-5">
              {GSC_BANDS.map((b, k) => (
                <div key={b} className="stat">
                  <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: BAND_COLORS[k] }} />{k ? `Positions ${BAND_LABEL[k]}` : BAND_LABEL[k]}</span>
                  <b>{n0(gsc.bands[b] ?? 0)}</b>
                  <small>{gp ? <>{prev}: {n0(gp.bands[b] ?? 0)}<Change value={pct(gsc.bands[b] ?? 0, gp.bands[b] ?? 0)} /></> : `No ${prev} numbers`}</small>
                </div>
              ))}
            </div>
            {history.length > 1 && <BandHistory months={history} bands={GSC_BANDS} />}
          </Block>
          <div className="grid gap-6 xl:grid-cols-2">
            <Block title="Top organic keywords" sub="The organic keywords that brought the most clicks.">
              <Table head={['Organic keyword', ['Clicks', 'num'], ['Shown', 'num'], ['Position', 'num']]}
                rows={gsc.topQueries.map((q) => [q.query, n0(q.clicks), n0(q.impressions), q.position == null ? '—' : n1(q.position)])} />
            </Block>
            <Block title="Top pages" sub="The pages that brought the most clicks, with the keyword behind most of them.">
              <Table head={['Page', ['Clicks', 'num'], ['Shown', 'num'], ['Position', 'num']]}
                rows={gsc.topPages.map((p) => [<div key="p" className="min-w-0"><div className="[overflow-wrap:anywhere]">{pathOf(p.page)}</div>{p.topQuery && <div className="sm">“{p.topQuery}”</div>}</div>, n0(p.clicks), n0(p.impressions), p.position == null ? '—' : n1(p.position)])} />
            </Block>
          </div>
          <Note name="note_gsc" text={notes.gsc ?? ''} edit={edit} label="What it means" hint="What these search numbers mean (optional)." />
        </Section>
      ) : <p className="panel sm m-0">No Google Search Console numbers for {monthLabel(month)}.</p>}

      {ga ? (
        <Section id="visits" title="Website visits" source="From Google Analytics: everyone who visited the site, wherever they came from.">
          {soFar(month, ga.days)}
          <Tiles prev={prev} tiles={[
            { label: 'Visits', v: ga.totals.sessions, p: gap?.totals.sessions },
            { label: 'Visitors', v: ga.totals.users, p: gap?.totals.users },
            { label: 'New visitors', v: ga.totals.newUsers, p: gap?.totals.newUsers },
            { label: 'Page views', v: ga.totals.views, p: gap?.totals.views },
            { label: 'Engaged visits', v: rate(ga.totals.engaged, ga.totals.sessions), p: gap ? rate(gap.totals.engaged, gap.totals.sessions) : null, as: 'share' },
            { label: 'Time per visit', v: rate(ga.totals.engagementSec, ga.totals.sessions), p: gap ? rate(gap.totals.engagementSec, gap.totals.sessions) : null, as: 'time' },
            { label: 'Key events', v: ga.totals.keyEvents, p: gap?.totals.keyEvents },
          ]} />
          <p className="sm m-0">An engaged visit lasted 10 seconds or more, saw two pages or led to a key event. Key events are the actions set up to count in Google Analytics, such as calls, forms and bookings.</p>
          <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
            <Block title="Visits by channel"><RankBars label="Visits by channel" rows={channels} /></Block>
            <Block title="Visits by device"><RankBars label="Visits by device" rows={ga.devices.map((d) => ({ label: d.name, value: d.sessions }))} /></Block>
          </div>
          <details>
            <summary className="sm cursor-pointer">Every channel’s numbers</summary>
            <div className="mt-2"><Table head={['Channel', ['Visits', 'num'], ['Visitors', 'num'], ['New', 'num'], ['Engaged', 'num'], ['Time per visit', 'num'], ['Key events', 'num']]}
              rows={ga.channels.map((c) => [c.name, n0(c.sessions), n0(c.users), n0(c.newUsers), share(c.engaged, c.sessions), c.sessions ? dur(c.engagementSec / c.sessions) : '—', n0(c.keyEvents)])} /></div>
          </details>
          <div className="grid gap-6 xl:grid-cols-2">
            <Block title="Top landing pages" sub="Where visits started.">
              <Table head={['Page', ['Visits', 'num'], ['Engaged', 'num'], ['Key events', 'num']]}
                rows={ga.pages.map((p) => [<span key="p" className="[overflow-wrap:anywhere]">{p.page}</span>, n0(p.sessions), share(p.engaged, p.sessions), n0(p.keyEvents)])} />
            </Block>
            <Block title="Key events" sub="Each action counted, and how many people did it.">
              <Table head={['Key event', ['Times', 'num'], ['People', 'num']]} rows={ga.events.map((e) => [eventName(e.name), n0(e.count), n0(e.users)])} empty="No key events this month." />
            </Block>
          </div>
          <Block title="Visits from AI assistants" sub="People who came to the site from a link in ChatGPT, Perplexity, Gemini, Copilot or another AI assistant.">
            <Table head={['Assistant', ['Visits', 'num'], [prev, 'num'], ['Engaged', 'num'], ['Key events', 'num']]} empty="No visits from AI assistants this month."
              rows={ga.ai.map((a) => [a.source, n0(a.sessions), aiBefore(a.source) == null ? '—' : n0(aiBefore(a.source)!), share(a.engaged, a.sessions), n0(a.keyEvents)])} />
          </Block>
          <Note name="note_ga4" text={notes.ga4 ?? ''} edit={edit} label="What it means" hint="What these visits mean (optional)." />
        </Section>
      ) : <p className="panel sm m-0">No Google Analytics numbers for {monthLabel(month)}.</p>}

      {gbp && (
        <Section id="profile" title="Google Business Profile" source="From Google: how often the business’s profile showed up on Google Search and Maps, and what people did there.">
          {soFar(month, gbp.days)}
          {f.gbpLocations?.length
            ? <PanelTabs label="Business Profile locations" labels={[`All ${f.gbpLocations.length} locations`, ...f.gbpLocations.map((l) => l.name)]}>
                {[<Profile key="all" gbp={gbp} bp={bp} keywords={f.gbpKeywords} prev={prev} />,
                  ...f.gbpLocations.map((l) => <Profile key={l.location} gbp={l.gbp} bp={l.gbpPrev} keywords={l.keywords} prev={prev} />)]}
              </PanelTabs>
            : <Profile gbp={gbp} bp={bp} keywords={f.gbpKeywords} prev={prev} />}
          <Note name="note_gbp" text={notes.gbp ?? ''} edit={edit} label="What it means" hint="What the profile numbers mean (optional)." />
        </Section>
      )}

      <section id="work" className="panel">
        <h2>Work that went live in {monthLabel(month)}</h2>
        {live.length ? (
          <ul className="m-0 grid gap-1.5 p-0">
            {live.map((i, n) => <li key={n} className="flex list-none flex-wrap items-baseline gap-x-2"><span className="pill px-1.5 py-0">{KIND_LABEL[i.kind] ?? i.kind}</span>{i.url && /^https?:\/\//i.test(i.url) ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="text-orange-soft">{i.name}</a> : <span>{i.name}</span>}</li>)}
          </ul>
        ) : <p className="text-muted m-0">Nothing went live this month.</p>}
      </section>

      {(edit || notes.next?.trim()) && (
        <section id="next" className="panel grid gap-3">
          <h2 className="m-0">Next steps</h2>
          {edit ? <Note name="note_next" text={notes.next ?? ''} edit label="What we’ll do next" rows={6} hint="What the team will work on next month (optional)." />
            : <Markdown text={notes.next ?? ''} className="article article-strategy" />}
        </section>
      )}
      {f.madeAt && <p className="sm m-0">Numbers as of {when(new Date(f.madeAt))}.</p>}
    </div>
  )
}
