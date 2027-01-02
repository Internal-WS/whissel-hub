// The keywords in a client's strategy, read from its Markdown tables, for planning a month from the strategy (the Plan
// sheet’s "Add from strategy", src/views/PlanSheet.tsx). Strategies are written in a few layouts (the Phase 7-14
// layout: keyword bank, keyword-to-URL map, blog topics, content calendar; older ones with "Website keywords" and
// "100 blog topics"), so columns are found by their header: the keyword, and where there are any, title, URL, type,
// intent or funnel stage, volume, difficulty, priority and month. The same keyword in several tables is one row.
// Competitor, Business Profile, tracking, linking and redirect tables are left out. Plain module (no server-only).
import { KIND_LABEL } from './format'
import { cleanIntent, normKw } from './seo'

export type StrategyKeyword = {
  key: string // normKw(keyword)
  keyword: string
  kind: string | null // a deliverable type it names (blog, service, location…), when it says
  title: string | null
  path: string | null // the URL path it names, e.g. /blog/go-kart-height-requirement/
  live: boolean // the page exists already ("(live)"): a refresh
  intent: string | null
  volume: number | null
  kd: number | null
  priority: string | null
  month: string | null // YYYY-MM-01, from the content calendar
  sources: string[] // the strategy sections it's in
}

const SKIP_SECTION = /competitor|gmb|gbp|business profile|tracking|reporting|dashboard|linking|schema|tech stack|redirect/i
const KEYWORD_COL = /^(primary |primary target |target |focus )?keywords?( \(\d+\))?$/
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const period = (y: number, m: number) => { const t = y * 12 + m; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}-01` } // m: 0-11, may overflow

const clean = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
const cells = (line: string) => { const c = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|'); return c.map(clean) }
const num = (s: string | undefined) => { const m = s?.replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null }
const none = (s: string | undefined) => !s || /^(n\/a|-|—|–|tbd|none)$/i.test(s.trim())

// the deliverable type a cell names ("Blog Post", "Location Page", "Service page"…), or one guessed from the URL path
export function kindOf(text: string | null | undefined, path?: string | null): string | null {
  const t = (text ?? '').toLowerCase()
  for (const k of Object.keys(KIND_LABEL)) {
    if (k === 'gbp' || ['ad', 'landing', 'video', 'graphic'].includes(k)) continue
    const word = KIND_LABEL[k].toLowerCase().split(' ')[0].replace(/s$/, '') // blog, location, service, industry…
    if (t.includes(word)) return k
  }
  if (/\bpost\b|article|guide/.test(t)) return 'blog'
  const p = (path ?? '').toLowerCase()
  if (p.startsWith('/blog/') || p.startsWith('/blogs/')) return 'blog'
  if (/^\/(locations?|areas?-?served|service-areas?)\//.test(p)) return 'location'
  if (/^\/(services?)\//.test(p)) return 'service'
  if (/^\/(regions?|areas?)\//.test(p)) return 'area'
  if (/^\/(industr(y|ies))\//.test(p)) return 'industry'
  if (/^\/(products?)\//.test(p)) return 'product'
  if (/^\/(collections?)\//.test(p)) return 'collection'
  return null
}

// a search intent from an intent or funnel-stage cell
export function intentOf(text: string | null | undefined): string | null {
  const t = (text ?? '').toLowerCase()
  const word = cleanIntent(t.split(/[\s/,(]/)[0])
  if (word) return word
  if (/inform|awareness|tofu|top/.test(t)) return 'informational'
  if (/commerc|consideration|mofu|middle/.test(t)) return 'commercial'
  if (/transact|decision|bofu|bottom|purchase|conversion/.test(t)) return 'transactional'
  if (/navigat|brand/.test(t)) return 'navigational'
  return null
}

// "Month 1 = January 2027", "Month 1 (Oct 2026)": where the calendar starts
function calendarStart(body: string): string | null {
  const m = body.match(/month\s*1\b[^a-z0-9]{0,6}(?:is\s+|starts?\s+)?\(?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})/i)
  return m ? period(Number(m[2]), MONTHS.indexOf(m[1].toLowerCase().slice(0, 3))) : null
}

// a calendar's month cell: "January", "Jan 2027", "Month 3", "Month 1 (Oct 2026)"
export function monthOf(cell: string, start: string | null, fallback: string): string | null {
  const t = cell.toLowerCase()
  const named = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})?/)
  if (named) {
    const mi = MONTHS.indexOf(named[1])
    if (named[2]) return period(Number(named[2]), mi)
    // no year: the first one on or after the calendar's start (or the strategy's own month)
    const from = start ?? fallback, fy = Number(from.slice(0, 4)), fm = Number(from.slice(5, 7)) - 1
    return period(mi >= fm ? fy : fy + 1, mi)
  }
  // "Month 3", "1 (Month 1)", "Month 4+": counted from the calendar's start, or the strategy's own month when it has none
  const nth = t.match(/month\s*(\d{1,2})/), from = start ?? fallback
  if (nth) return period(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1 + Number(nth[1]) - 1)
  return null
}

const firstKeyword = (s: string) => s.split(/[;,]|\s\/\s/)[0].replace(/\(.*?\)/g, '').trim()
function pathIn(s: string | undefined): { path: string | null; live: boolean } {
  if (!s) return { path: null, live: false }
  const m = s.match(/(?:^|\s|:)(\/[a-z0-9\-_/]*)/i)
  return { path: m ? m[1] : null, live: /\(live\)/i.test(s) }
}

type Section = { title: string; body: string }

// every keyword in the strategy's tables; `asOf` (YYYY-MM-01) places calendar months given without a year
export function strategyKeywords(sections: Section[], asOf: string): StrategyKeyword[] {
  const out = new Map<string, StrategyKeyword>()
  for (const s of sections) {
    if (SKIP_SECTION.test(s.title)) continue
    const start = calendarStart(s.body)
    const lines = s.body.split('\n')
    let heading = ''
    for (let i = 0; i < lines.length; i++) {
      if (/^#{1,6}\s/.test(lines[i])) { heading = lines[i].toLowerCase(); continue }
      if (!/^\s*\|/.test(lines[i]) || !/^\s*\|\s*(?::-+:?|-+:|-{2,})/.test(lines[i + 1] ?? '')) continue
      // tables copied from Google Docs have an empty header row and their real headings as the first row under it
      if (cells(lines[i]).every((h) => !h) && /^\s*\|/.test(lines[i + 2] ?? '')) { lines.splice(i, 3, lines[i + 2], lines[i + 1]) }
      const head = cells(lines[i]).map((h) => h.toLowerCase())
      const col = (re: RegExp) => head.findIndex((h) => re.test(h))
      const kc = col(KEYWORD_COL)
      if (kc < 0 || head.some((h) => /competitor|reason removed|gmb placement|local rel/.test(h))) { i++; continue }
      const c = {
        title: col(/blog title|page title|^title$|working title|title \/ url|content piece/),
        path: col(/url slug|^url$|target url|new url|page url|assigned url|target page$|blog post target|collection url|title \/ url|content piece/),
        type: col(/^type$|page type|content type|post type/),
        intent: col(/^intent$|funnel|stage/),
        volume: col(/^vol|volume/),
        kd: col(/^kd$|difficulty/),
        priority: col(/priority/),
        month: col(/^month$/),
      }
      const sectionKind = /blog/i.test(s.title) ? 'blog' : null
      const sectionIntent = /informational/.test(heading) ? 'informational' : /commercial|transactional/.test(heading) ? 'commercial' : null
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
        const r = cells(lines[i])
        const keyword = firstKeyword(r[kc] ?? '')
        const key = normKw(keyword)
        if (!key || key.length < 3 || none(keyword)) continue
        const pieceCell = c.title >= 0 ? r[c.title] : undefined
        const { path, live } = pathIn(c.path >= 0 ? r[c.path] : undefined)
        // "#7 /blog/x/: Title" (a calendar's content piece) or "/x/ (live): Title"
        const title = pieceCell ? (pieceCell.includes(': ') && /\//.test(pieceCell.split(': ')[0]) ? pieceCell.split(': ').slice(1).join(': ') : pieceCell).replace(/^#\d+\s*/, '').trim() || null : null
        const row: StrategyKeyword = {
          key, keyword, title: title && !/^\//.test(title) ? title : null, path, live,
          kind: kindOf(c.type >= 0 ? r[c.type] : null, path) ?? sectionKind,
          intent: (c.intent >= 0 ? intentOf(r[c.intent]) : null) ?? sectionIntent ?? (sectionKind ? 'informational' : null),
          volume: c.volume >= 0 && !none(r[c.volume]) ? num(r[c.volume]) : null,
          kd: c.kd >= 0 && !none(r[c.kd]) ? num(r[c.kd]) : null,
          priority: c.priority >= 0 && !none(r[c.priority]) ? r[c.priority] : null,
          // a Month column, or a priority cell that names one ("1 (Month 1)", as in a build roadmap)
          month: c.month >= 0 ? monthOf(r[c.month] ?? '', start, asOf) : c.priority >= 0 && /month\s*\d/i.test(r[c.priority] ?? '') ? monthOf(r[c.priority], start, asOf) : null,
          sources: [s.title],
        }
        const had = out.get(key)
        if (!had) { out.set(key, row); continue }
        // the same keyword elsewhere: fill in what's missing; a calendar's month and type win
        for (const f of ['title', 'path', 'intent', 'volume', 'kd', 'priority'] as const) if (had[f] == null && row[f] != null) (had as Record<string, unknown>)[f] = row[f]
        if (row.month && !had.month) had.month = row.month
        if (row.kind && (c.month >= 0 || !had.kind)) had.kind = row.kind
        had.live ||= row.live
        if (!had.sources.includes(s.title)) had.sources.push(s.title)
      }
      i--
    }
  }
  return [...out.values()]
}
