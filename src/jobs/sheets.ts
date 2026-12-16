// Google Sheets → content_items: brings in the SEO deliverables from each client's Progress Sheet.
// The master sheet (SHEETS_MASTER_ID, Mark's Progress Sheets) lists every client with a link to their sheet on its
// "Progress Sheet" tab. Each client sheet has one tab per deliverable type (Blog Posting, Location Pages, ...).
// Never reads tabs that hold logins (Backlink Submission, Citation Builder, ...): only the deliverable tabs below.
// GMB posts come from the GMB Calendar / GMB Posting tab, which has its own layout (see readGmb).
import { getJson, dayIn, type Client } from './common'
import { googleToken } from './google'

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly'
const LIVE = ['published', 'optimized']
const API = 'https://sheets.googleapis.com/v4/spreadsheets'

// tab name → deliverable type. Checked in order; tabs that match nothing are skipped.
const TABS: [RegExp, string][] = [
  [/gmb|backlink|citation|bookmark|schema|technical|audit|docs?\b|kpi|speed|stacking|competitor|redirect|optimi[sz]ation suggestion|keywords from|faq|copy of|directories|password/i, ''],
  [/blog/i, 'blog'], [/toronto|area/i, 'area'], [/owner|buyer/i, 'owner'], [/rental/i, 'rental'], [/experience/i, 'experience'],
  [/benefit/i, 'benefit'], [/industr/i, 'industry'], [/collection/i, 'collection'], [/product/i, 'product'], [/location/i, 'location'], [/service/i, 'service'],
]
export const kindOfTab = (title: string) => TABS.find(([re]) => re.test(title))?.[1] ?? ''

// the sheets' status words → the hub's statuses
const STATUS: [RegExp, string][] = [
  [/^to.?do$/i, 'planned'], [/need(s)? image|insert image/i, 'needs_image'], [/need(s)? adjust/i, 'changes_requested'], [/need(s)? review|internal review/i, 'internal_qa'],
  [/final qa/i, 'final_qa'], [/client.?s? (review|approval)|need(s)? approval/i, 'client_review'], [/^approved?\b/i, 'approved'], [/schedul/i, 'scheduled'],
  // "For Optimization" isn't implemented yet: still a draft
  [/for optimi[sz]ation/i, 'drafting'], [/optimi[sz]ed/i, 'optimized'], [/implemented|posted|index/i, 'published'],
  [/need(s)? to create|keyword strategy|create content/i, 'planned'],
]
export const statusOf = (s: string) => STATUS.find(([re]) => re.test(s.trim()))?.[1]

export function indexOf(s: string) {
  const v = s.trim().toLowerCase()
  if (!v || /^to.?do$/.test(v)) return 'unknown'
  if (/quota/.test(v)) return 'quota_exceeded'
  if (/request/.test(v)) return 'pending'
  if (/not|noindex|404|redirect/.test(v)) return 'not_indexed'
  if (/index/.test(v)) return 'indexed'
  return 'unknown'
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
// "November", "Janurary", "Month 3 - November", "July - Month 2", "SEPT 2025" → [month 0-11, year or null]
export function monthOf(s: string): [number, number | null] | null {
  const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(20\d\d))?/i.exec(s)
  return m ? [MONTHS.indexOf(m[1].toLowerCase()), m[2] ? Number(m[2]) : null] : null
}

// what each column is for, from its header
type Role = 'month' | 'status' | 'refresh' | 'index' | 'live' | 'keyword' | 'title' | 'category' | 'backup'
function roleOf(h: string): Role | null {
  const v = h.trim().toLowerCase()
  if (!v) return null
  if (/live (url|link)/.test(v)) return 'live' // "Refreshed Live URL" too: the original Live URL column comes first
  if (/refresh/.test(v)) return 'refresh'
  if (/index/.test(v)) return 'index'
  if (/status/.test(v)) return 'status'
  if (/^month/.test(v)) return 'month'
  if (/main page|^categor/.test(v)) return 'category'
  if (/back[\s-]*up/.test(v)) return 'backup' // the doc link; newer rows often have the title only here
  if (/keyword|^cities$|^locations?$|^area$|^services?$|url structure|^topic$/.test(v)) return 'keyword'
  if (/sub-page|topic|title|blog post|content$|^content\b|^page content/.test(v) && !/back[\s-]*up/.test(v)) return 'title'
  return null
}

/* eslint-disable @typescript-eslint/no-explicit-any -- Sheets grid JSON is loosely typed */
type Cell = { text: string; link?: string }
export type Row = { kind: string; tab: string; key: string; status: string; rawStatus: string; period: string | null; category: string | null; keyword: string | null; title: string | null
  docUrl: string | null; liveUrl: string | null; indexStatus: string; refreshStatus: string | null
  cta?: string | null; linkedUrl?: string | null; slot?: number | null; body?: string | null } // GMB posts only

const linkOf = (v: any): string | undefined =>
  v?.hyperlink ?? v?.textFormatRuns?.find((r: any) => r.format?.link?.uri)?.format.link.uri ?? v?.chipRuns?.find((c: any) => c.chip?.richLinkProperties?.uri)?.chip.richLinkProperties.uri
const cellsOf = (row: any): Cell[] => (row?.values ?? []).map((v: any) => ({ text: String(v?.formattedValue ?? '').trim(), link: linkOf(v) }))
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const iso = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}-01`

// One tab → deliverable rows. Month and category cells are often merged over a group of rows, so they carry down.
// Months carry no year in most sheets, so years come from row order (see the end of readTab).
export function readTab(tab: string, kind: string, rows: any[]): Row[] {
  const grid = rows.map(cellsOf)
  const h = grid.slice(0, 8).findIndex((r) => r.filter((c) => roleOf(c.text)).length >= 3)
  if (h < 0) return []
  const roles = grid[h].map((c) => roleOf(c.text))
  // with no keyword or title column, "Main Page" is the page itself, not a group heading
  if (!roles.some((r) => r === 'keyword' || r === 'title')) roles.forEach((r, i) => { if (r === 'category') roles[i] = 'keyword' })
  // headers that don't say (a stray "l" or a blank): find the month and title columns from what's in them
  const body = grid.slice(h + 1), width = Math.max(0, ...grid.map((r) => r.length))
  const free = (i: number) => !roles[i] && i < width
  const countIn = (i: number, test: (t: string) => boolean) => body.filter((r) => r[i] && test(r[i].text)).length
  if (!roles.includes('month')) {
    const i = [...Array(width).keys()].find((i) => free(i) && countIn(i, (t) => /^\s*(month\s*\d+\s*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(t)) >= 3)
    if (i != null) roles[i] = 'month'
  }
  if (!roles.includes('status')) {
    // a status column headed only "Blog" or left blank: the free column whose cells read like statuses
    const i = [...Array(width).keys()].find((i) => free(i) && countIn(i, (t) => !!statusOf(t) && t.length < 30) >= 3)
    if (i != null) roles[i] = 'status'
  }
  if (!roles.some((r) => r === 'keyword' || r === 'title')) {
    const best = [...Array(width).keys()].filter(free).map((i) => [i, countIn(i, (t) => t.length >= 12 && !/^https?:|^(true|false)$/i.test(t))]).sort((a, b) => b[1] - a[1])[0]
    if (best && best[1] >= 3) roles[best[0]] = 'title'
  }
  const first = (r: Cell[], role: Role) => r.find((c, i) => roles[i] === role && c.text)
  const out: (Row & { month: [number, number | null] | null })[] = []
  const seen = new Map<string, number>()
  // each month column carries down on its own; the leftmost one wins (it's usually the merged group label)
  const monthCols = roles.flatMap((r, i) => (r === 'month' ? [i] : [])), lastByCol = new Map<number, Cell>()
  let lastCategory: Cell | undefined
  for (const r of body) {
    const keyword = first(r, 'keyword'), statusCell = first(r, 'status'), backup = first(r, 'backup')
    // newer rows often leave the title column empty and have the title (linked to the doc) only under "Back up Files"
    const ownTitle = first(r, 'title'), titleCell = ownTitle ?? (keyword ? undefined : backup)
    const text = titleCell?.text || keyword?.text
    const hasMonth = monthCols.some((i) => r[i] && monthOf(r[i].text))
    // a gap row (no item, no month) ends the merged month and category above it
    if (!text && !hasMonth) { lastByCol.clear(); lastCategory = undefined; continue }
    for (const i of monthCols) if (r[i] && monthOf(r[i].text)) lastByCol.set(i, r[i])
    const lastMonth = monthCols.map((i) => lastByCol.get(i)).find(Boolean)
    lastCategory = first(r, 'category') ?? lastCategory
    if (!text || /^(month|post)\s*#?\d+$|^20\d\d$/i.test(text.trim())) continue // a month or year heading on its own row, or a section heading
    const rawStatus = statusCell?.text ?? ''
    const live = r.find((c, i) => roles[i] === 'live' && (c.link || /^(https?:\/\/|[\w-]+\.\w{2,}\/)/i.test(c.text)))
    const liveUrl = live ? (live.link ?? (live.text.startsWith('http') ? live.text : `https://${live.text}`)) : null
    // no status: a live link means it's up, a linked doc means it's being written, otherwise it's a planned topic
    const hasDoc = !!(first(r, 'title')?.link ?? keyword?.link ?? backup?.link)
    let status = statusOf(rawStatus) ?? (rawStatus ? 'planned' : liveUrl ? 'published' : hasDoc ? 'drafting' : 'planned')
    if (status === 'published' && !liveUrl && /^to.?do$/i.test(rawStatus)) status = 'planned'
    // "Done Optimized" or "Optimized" with nothing live: the content is written and optimized, not posted
    if (LIVE.includes(status) && !liveUrl && /\bdone\b|optimi[sz]ed/i.test(rawStatus)) status = 'drafting'
    const refresh = first(r, 'refresh')?.text ?? ''
    const monthCell = lastMonth
    const base = `${kind}|${norm(keyword?.text ?? '')}|${norm(titleCell?.text ?? '')}` // not the month: a moved month updates, not duplicates
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    out.push({
      kind, tab, key: `${norm(tab)}|${base}${n > 1 ? `|${n}` : ''}`, status, rawStatus, period: null, month: monthCell ? monthOf(monthCell.text) : null,
      category: lastCategory?.text || null, keyword: keyword?.text || null, title: titleCell?.text || backup?.text || null, docUrl: titleCell?.link ?? keyword?.link ?? backup?.link ?? null, liveUrl,
      indexStatus: indexOf(first(r, 'index')?.text ?? ''), refreshStatus: /optimi[sz]ed/i.test(refresh) ? 'Optimized' : /implemented/i.test(refresh) ? 'Implemented' : null,
    })
  }
  placeYears(out)
  return out.map(({ month: _m, ...r }) => r) // eslint-disable-line @typescript-eslint/no-unused-vars
}

// years: lay the tab out in order (each row takes the year closest to the row above), then place that timeline as
// late as it can go while published work is no later than next month and other started work no more than 3 months
// ahead. A tab with only planned work starts with last month. A month written with its year fixes the timeline.
function placeYears(out: { month: [number, number | null] | null; status: string; period: string | null }[]) {
  const [ty, tm] = dayIn(0).split('-').map(Number), now = ty * 12 + (tm - 1)
  const dated = out.map((r, i) => (r.month ? i : -1)).filter((i) => i >= 0)
  if (dated.length) {
    const rel = new Map<number, number>()
    let at = out[dated[0]].month![0]
    for (const i of dated) { const m = out[i].month!; at = Math.round((at - m[0]) / 12) * 12 + m[0]; rel.set(i, at) }
    const fixed = dated.find((i) => out[i].month![1])
    let shift: number
    if (fixed != null) shift = out[fixed].month![1]! * 12 + out[fixed].month![0] - rel.get(fixed)!
    else {
      const caps = dated.flatMap((i) => (LIVE.includes(out[i].status) ? [now + 1 - rel.get(i)!] : out[i].status !== 'planned' ? [now + 3 - rel.get(i)!] : []))
      shift = caps.length ? Math.floor(Math.min(...caps) / 12) * 12 : Math.ceil((now - 1 - rel.get(dated[0])!) / 12) * 12
      // a few mistyped statuses (next month's drafts marked "Optimized") mustn't push a whole tab back a year:
      // allow up to 5% of the started rows to break the rule
      const allowed = Math.floor(caps.length * 0.05)
      while (caps.length && caps.filter((c) => c < shift + 12).length <= allowed) shift += 12
    }
    for (const i of dated) { const v = rel.get(i)! + shift; out[i].period = iso(Math.floor(v / 12), v % 12) }
  }
}

// The GMB tab: one block per month, the 4 posts side by side in columns B onward.
//   Month 3 - November      ← starts a block ("Month 3", "Month 3 - November", "November")
//   Type | Content/Title | Image | CTA | Blog/Services URL | GMB Post Link | Status | Month (a month name per post)
// Months come from the post's "Month" row, else the block heading; headings with no month name ("Month 1") count
// from `start`, the client's first month in their other tabs. With no Status row: a post link means posted,
// A post link means posted, whatever the Status row says (the team adds the link once it's up). "Scheduled in Search
// Atlas" in the link cell means scheduled, unless the Status row says posted. Otherwise the Status row is used as
// written; with no Status row, a post is a draft.
const GMB_ROWS: [RegExp, string][] = [
  [/^type/, 'type'], [/content|title|caption|copy/, 'text'], [/^cta|call to action|button/, 'cta'], [/post link|gmb link|live/, 'link'],
  [/url|link/, 'url'], [/^status/, 'status'], [/^month$|^date|^posted on/, 'month'],
]
export function readGmb(tab: string, rows: any[], start: string | null): Row[] {
  const grid = rows.map(cellsOf)
  type Post = Row & { month: [number, number | null] | null; seq: number }
  const out: Post[] = []
  const seen = new Map<string, number>()
  let block: { label: string; month: [number, number | null] | null; seq: number; cells: Map<string, Cell[]> } | null = null
  let seq = -1
  const flush = () => {
    if (!block) return
    const text = block.cells.get('text') ?? []
    const base = /month\s*\d+/i.exec(block.label)?.[0] ?? block.label
    const n = (seen.get(norm(base)) ?? 0) + 1
    seen.set(norm(base), n)
    for (let c = 1; c < text.length; c++) {
      const body = text[c]?.text
      if (!body || body.length < 4) continue
      const at = (k: string) => block!.cells.get(k)?.[c]
      const link = at('link'), url = at('url'), rawStatus = at('status')?.text ?? ''
      const linkUrl = link?.link ?? (/^https?:\/\//.test(link?.text ?? '') ? link!.text : null)
      // the team adds the post link once it's up, so a link means posted even when the Status row wasn't updated
      const said = statusOf(rawStatus)
      // "Scheduled in Search Atlas" (or BrightLocal) in the link cell: scheduled, even when the Status row still says "Approved"
      const scheduled = /schedul/i.test(link?.text ?? '')
      const status = linkUrl ? (said && LIVE.includes(said) ? said : 'published') : scheduled && !(said && LIVE.includes(said)) ? 'scheduled' : said ?? ''
      const month = monthOf(at('month')?.text ?? '') ?? block.month
      const first = body.split(/\n/)[0].trim()
      out.push({
        kind: 'gbp', tab, key: `${norm(tab)}|gbp|${norm(base)}${n > 1 ? `|${n}` : ''}|${c}`, status: status || 'drafting', rawStatus, period: null, month, seq: block.seq,
        category: at('type')?.text || null, keyword: null, title: first.length > 150 ? `${first.slice(0, 147)}…` : first, docUrl: text[c]?.link ?? null,
        liveUrl: linkUrl, indexStatus: 'unknown', refreshStatus: null, cta: at('cta')?.text || null,
        linkedUrl: url?.link ?? (/^https?:\/\//.test(url?.text ?? '') ? url!.text : null), slot: c <= 4 ? c : null, body,
      })
    }
  }
  for (const r of grid) {
    const head = r[0]?.text ?? '', rest = r.slice(1).some((c) => c.text)
    if (/^\s*month\s*\d+/i.test(head) || (!rest && monthOf(head) && head.length < 30)) { flush(); block = { label: head, month: monthOf(head), seq: ++seq, cells: new Map() }; continue }
    if (!block || /^\s*year\s*\d+/i.test(head)) continue
    let role = GMB_ROWS.find(([re]) => re.test(head.trim().toLowerCase()))?.[1]
    // no label at all (some tabs put the post text straight under "Post #1 … #4")
    if (!role && !head.trim() && r.slice(1).filter((c) => c.text.length >= 12 && !/^post\s*#?\d+$/i.test(c.text) && !/^https?:/.test(c.text)).length >= 2) role = 'text'
    if (role && !block.cells.has(role)) block.cells.set(role, r)
  }
  flush()
  // blocks headed only "Month 7" between named ones: count from the nearest named block
  const named = out.filter((p) => p.month)
  for (const p of out) if (!p.month && named.length) {
    const near = named.reduce((a, b) => (Math.abs(b.seq - p.seq) < Math.abs(a.seq - p.seq) ? b : a))
    p.month = [(((near.month![0] + p.seq - near.seq) % 12) + 12) % 12, null]
  }
  if (named.length) placeYears(out)
  else if (start) {
    // no month names anywhere: Month 1 is the client's first month
    const [y, m] = start.split('-').map(Number)
    for (const p of out) { const v = y * 12 + (m - 1) + p.seq; p.period = iso(Math.floor(v / 12), v % 12) }
  }
  return out.map(({ month: _m, seq: _s, ...r }) => r) // eslint-disable-line @typescript-eslint/no-unused-vars
}

async function grid(id: string, ranges: string[], token: string) {
  const q = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')
  const fields = 'sheets(properties(title),data(rowData(values(formattedValue,hyperlink,textFormatRuns(format(link(uri))),chipRuns(chip(richLinkProperties(uri)))))))'
  return getJson<{ sheets: { properties: { title: string }; data?: { rowData?: any[] }[] }[] }>(
    `${API}/${id}?includeGridData=true&fields=${encodeURIComponent(fields)}&${q}`, { headers: { authorization: `Bearer ${token}` } })
}

// client name as written in the master sheet → its Progress Sheet id
export async function clientSheets(): Promise<{ name: string; id: string }[]> {
  const master = process.env.SHEETS_MASTER_ID
  if (!master) throw new Error('SHEETS_MASTER_ID isn’t set in .env')
  const token = await googleToken(SCOPE)
  const g = await grid(master, [`'Progress Sheet'!A1:C200`], token)
  const out: { name: string; id: string }[] = []
  for (const row of g.sheets[0]?.data?.[0]?.rowData ?? []) {
    const [name, link] = cellsOf(row)
    const id = /spreadsheets\/d\/([\w-]+)/.exec(link?.link ?? link?.text ?? '')?.[1]
    if (name?.text && id && id !== master) out.push({ name: name.text, id })
  }
  return out
}

export async function readClientSheet(id: string) {
  const token = await googleToken(SCOPE)
  const meta = await getJson<{ properties: { title: string }; sheets: { properties: { title: string } }[] }>(
    `${API}/${id}?fields=properties.title,sheets.properties.title`, { headers: { authorization: `Bearer ${token}` } })
  const all = meta.sheets.map((s) => s.properties.title)
  const tabs = all.filter((t) => kindOfTab(t)), gmb = all.find((t) => /gmb/i.test(t) && !/copy of/i.test(t))
  const skipped = all.filter((t) => !kindOfTab(t) && t !== gmb)
  if (!tabs.length && !gmb) return { title: meta.properties.title, rows: [] as Row[], skipped }
  const ranges = [...tabs.map((t) => `'${t.replace(/'/g, "''")}'!A1:Z700`), ...(gmb ? [`'${gmb.replace(/'/g, "''")}'!A1:Z1200`] : [])]
  const g = await grid(id, ranges, token)
  const rows = g.sheets.filter((s) => s.properties.title !== gmb).flatMap((s) => readTab(s.properties.title, kindOfTab(s.properties.title), s.data?.[0]?.rowData ?? []))
  const start = rows.map((r) => r.period).filter(Boolean).sort()[0]?.slice(0, 7) ?? null
  const gs = g.sheets.find((s) => s.properties.title === gmb)
  if (gs) rows.push(...readGmb(gmb!, gs.data?.[0]?.rowData ?? [], start))
  return { title: meta.properties.title, rows, skipped }
}

// "Axis Theraphy" → Axis Therapy & Performance: the first 6 letters must match exactly one hub client
export function matchClient(name: string, list: Client[]): Client | undefined {
  const k = (s: string) => s.toLowerCase().replace(/\b(ws|the)\b/g, '').replace(/[^a-z0-9]/g, '')
  const want = k(name)
  if (!want) return undefined
  const exact = list.filter((c) => k(c.name) === want)
  if (exact.length === 1) return exact[0]
  const p = want.slice(0, 6), hits = list.filter((c) => k(c.name).startsWith(p))
  return hits.length === 1 ? hits[0] : undefined
}
