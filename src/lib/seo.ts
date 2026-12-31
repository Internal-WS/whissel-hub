// Words, statuses and month helpers for the SEO and Marketing hubs. Safe to use on the server and in the browser.
import { KIND_LABEL, SEO_KINDS, MKT_KINDS, isMkt } from './format'
import type { ContentType } from '@/db/schema'

// SEO deliverables go through three QA steps (their workflow, src/lib/flow.ts): QA1 (a peer), QA2, then Final QA.
// Who does each is set on the workflow (Agency Hub → Workflows). [step key, label, the status while it waits there]
export const QA_STAGES = [['qa1', 'QA1', 'peer_qa'], ['qa2', 'QA2', 'internal_qa'], ['final_qa', 'Final QA', 'final_qa']] as const
export type QaStage = (typeof QA_STAGES)[number][0]
export const qaStage = (key: string | null | undefined) => QA_STAGES.find(([k]) => k === key)
// marketing deliverables have one internal check
export const MQA_NAME = 'Diego', MQA = `${MQA_NAME} - QA`

export type Hub = 'seo' | 'marketing'
export const HUB_BASE: Record<Hub, string> = { seo: '/seo', marketing: '/marketing' }
export const HUB_KINDS: Record<Hub, string[]> = { seo: SEO_KINDS, marketing: MKT_KINDS }
// where a QA session goes back to: SEO QA lives on My work's QA tile, marketing keeps its own QA page
export const qaHome = (base: string, stage: string, c?: string | null, m?: string | null) => {
  const p = new URLSearchParams(base === '/seo' ? { show: 'qa', stage } : { stage })
  if (c) p.set('c', c)
  if (m) p.set('m', m)
  return `${base === '/seo' ? '/seo/work' : `${base}/qa`}?${p}`
}
export const hubOf = (kind: string): Hub => (isMkt(kind) ? 'marketing' : 'seo')
export const itemHref = (i: { id: string; kind: string }) => `${HUB_BASE[hubOf(i.kind)]}/items/${i.id}`

// One status per deliverable, in order: Planned (a keyword under review) → Ready to write (approved on the Plan page, with
// its search intent) → Writing (from its first saved article) → QA1 → QA2 → Final QA → With client → Approved →
// Scheduled → Published. Sent back = "Fixes needed", from QA (qa_failed) or the client (changes_requested).
// needs_image and optimized are no longer used (migration 0028 and pnpm work:tidy); their labels stay for old History.
export const STATUSES = ['planned', 'ready', 'drafting', 'peer_qa', 'internal_qa', 'final_qa', 'qa_failed', 'client_review', 'changes_requested', 'approved', 'scheduled', 'published'] as const
export type Status = (typeof STATUSES)[number]
export const STATUS_LABEL: Record<string, string> = {
  planned: 'Planned', ready: 'Ready to write', drafting: 'Writing', peer_qa: 'QA1', internal_qa: 'QA2', final_qa: 'Final QA', qa_failed: 'Fixes needed (QA)', client_review: 'With client',
  changes_requested: 'Fixes needed (client)', approved: 'Approved', scheduled: 'Scheduled', published: 'Published',
  needs_image: 'Needs image', optimized: 'Published',
}
export const STATUS_PILL: Record<string, string> = {
  planned: '', ready: 'pill-blue', drafting: '', needs_image: 'pill-amber', peer_qa: 'pill-orange', internal_qa: 'pill-orange', final_qa: 'pill-orange', qa_failed: 'pill-red', client_review: 'pill-blue',
  changes_requested: 'pill-red', approved: 'pill-green', scheduled: 'pill-blue', published: 'pill-green', optimized: 'pill-green',
}
// a marketing deliverable's internal QA is Diego's
export const statusLabel = (s: string, kind?: string) => (kind && isMkt(kind) && s === 'internal_qa' ? MQA : STATUS_LABEL[s] ?? s)
export const LIVE = ['published', 'optimized']
export const DRAFT = ['drafting', 'qa_failed', 'changes_requested']
export const FIXES = ['qa_failed', 'changes_requested'] // sent back to the writer
export const INQA = ['peer_qa', 'internal_qa', 'final_qa', 'client_review', 'approved', 'scheduled']
export const REVIEW = ['peer_qa', 'internal_qa', 'final_qa', 'client_review'] // in review: white on the delivery bars
export const SCHEDULED = ['approved', 'scheduled'] // cleared to go out: light orange
export const PLAN_OPEN = ['planned', 'ready', 'drafting'] // not past writing, so it can move to another month
export const NOT_STARTED = ['planned', 'ready'] // nobody has written it yet

export const INDEX_LABEL: Record<string, string> = { unknown: 'Not checked', pending: 'Pending', indexed: 'Indexed', not_indexed: 'Not indexed', quota_exceeded: 'Quota exceeded' }
export const INDEX_PILL: Record<string, string> = { indexed: 'pill-green', not_indexed: 'pill-red', quota_exceeded: 'pill-red', pending: 'pill-amber' }

// what the team can do by hand from each status. Everything else moves on its own or has its own form: Ready to write is
// the Plan page's, Writing starts when the first article is saved, sending on is the workflow's (submitItem in
// src/lib/workflow.ts), QA and client decisions have their forms, and saving the live URL marks it published.
export const STAFF_MOVES: Record<string, [Status, string][]> = {
  peer_qa: [['drafting', 'Pull back to writing']],
  internal_qa: [['drafting', 'Pull back to writing']],
  final_qa: [['drafting', 'Pull back to writing']],
  approved: [['scheduled', 'Mark scheduled'], ['published', 'Mark published']],
  scheduled: [['published', 'Mark published']],
}
// marketing creative isn't always text, so its makers start it by hand
const MKT_MOVES: Record<string, [Status, string][]> = { planned: [['drafting', 'Start creating']] }

export const movesFor = (status: string, kind?: string): [Status, string][] => (kind && isMkt(kind) ? MKT_MOVES[status] : undefined) ?? STAFF_MOVES[status] ?? []
// statuses the writer sends on from (to QA, or back to the client): planned, writing, or sent back
// where a keyword stands before writing, for the Plan pages and Content writing (content_items.ai_status only adds the
// Claude API writer's part: being written, flagged by Claude or the connector, couldn't write it)
export type PlanState = 'needs_intent' | 'review' | 'flagged' | 'ready' | 'claude' | 'failed' | 'started'
export function planState(r: { kind: string; status: string; intent: string | null; aiStatus: string | null; content: string | null }): PlanState {
  if ((r.content ?? '').trim() || !NOT_STARTED.includes(r.status)) return 'started'
  if (r.status === 'ready') return r.aiStatus === 'writing' ? 'claude' : r.aiStatus === 'failed' ? 'failed' : 'ready'
  if (r.aiStatus === 'flagged') return 'flagged'
  return hasIntent(r.kind) && !r.intent ? 'needs_intent' : 'review'
}
// search intent (content_items.intent, migration 0022): blogs only, chosen with the client when the keywords are
// planned (the Plan tab, or add_deliverables), and given to the writer's prompt on the Content writing page
export const hasIntent = (kind: string) => kind === 'blog'
export const INTENTS = [['informational', 'Informational'], ['commercial', 'Commercial'], ['transactional', 'Transactional'], ['navigational', 'Navigational']] as const
export const intentLabel = (v: string | null | undefined) => INTENTS.find(([k]) => k === v)?.[1] ?? null
export const cleanIntent = (v: string) => (INTENTS.some(([k]) => k === v) ? v : null)
export const SUBMIT_FROM = ['planned', 'ready', 'drafting', 'qa_failed', 'changes_requested']

// the progress line on a marketing item (SEO items show their workflow's steps)
export const MKT_STEPS = [['planned', 'Planned'], ['writing', 'Creating'], ['internal_qa', MQA], ['client', 'Client'], ['approved', 'Approved'], ['live', 'Live']] as const
export const mktStep = (s: string) => ({ planned: 'planned', ready: 'planned', drafting: 'writing', needs_image: 'writing', qa_failed: 'writing', changes_requested: 'writing', internal_qa: 'internal_qa', client_review: 'client', approved: 'approved', scheduled: 'approved', published: 'live', optimized: 'live' })[s] ?? 'planned'

// the pipeline strip on a client's overview
export const TEAM_STAGES: [string, string, string[]][] = [['planned', 'Planned', ['planned']], ['ready', 'Ready to write', ['ready']], ['writing', 'Writing', ['drafting']], ['qa1', 'QA1', ['peer_qa']], ['qa2', 'QA2', ['internal_qa']],
  ['final', 'Final QA', ['final_qa']], ['fix', 'Fixes needed', ['qa_failed', 'changes_requested']], ['client', 'With client', ['client_review']], ['approved', 'Approved', ['approved', 'scheduled']], ['live', 'Live', ['published', 'optimized']]]

// address paths for each content type: /seo/clients/k1speed/blogs
export const KIND_PATH: Record<string, string> = { blog: 'blogs', location: 'locations', service: 'services', experience: 'experiences', industry: 'industries', benefit: 'benefits', product: 'products', collection: 'collections', rental: 'rentals', owner: 'owners', area: 'areas', gbp: 'gbp', ad: 'ads', landing: 'landing-pages', video: 'videos', graphic: 'graphics' }
export const PATH_KIND: Record<string, string> = Object.fromEntries(Object.entries(KIND_PATH).map(([k, p]) => [p, k]))
const oneOf = (label: string) => { const s = label.replace(/s$/, ''); return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s }

export type SeoType = { kind: string; label: string; one: string; short: string; target: number }
// a client's content types for one hub, in their order, with their own names and monthly targets
export function typesFor(client: { contentTypes: ContentType[] }, hub: Hub): SeoType[] {
  return client.contentTypes.filter((t) => HUB_KINDS[hub].includes(t.kind)).map((t) => {
    const label = t.label?.trim() || KIND_LABEL[t.kind] || t.kind
    return { kind: t.kind, label, one: oneOf(label), short: label.split(' ')[0], target: t.target ?? 0 }
  })
}
export const seoTypes = (client: { contentTypes: ContentType[] }) => typesFor(client, 'seo')
export const typeLabel = (client: { contentTypes: ContentType[] }, kind: string) => typesFor(client, hubOf(kind)).find((t) => t.kind === kind)?.label ?? KIND_LABEL[kind] ?? kind
export const typeOne = (client: { contentTypes: ContentType[] }, kind: string) => oneOf(typeLabel(client, kind))
export const cap = (t: string) => t.replace(/^./, (x) => x.toUpperCase())

type Named = { kind: string; slot: number | null; period: string | null; keyword: string | null; title: string | null }
export const itemName = (i: Named) => (i.kind === 'gbp' ? `GBP post #${i.slot ?? '?'} · ${monthLabel(i.period)}` : i.kind === 'landing' ? i.title || i.keyword || 'Untitled' : i.keyword || i.title || 'Untitled')

// ── months: periods are the first day of a month, 'YYYY-MM-01'
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
// today's date in Toronto, where the team works
export const torontoDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
export const thisMonth = () => `${torontoDay().slice(0, 7)}-01`
export const addMonths = (p: string, n: number) => { let y = +p.slice(0, 4), m = +p.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${pad(m + 1)}-01` }
export const isPeriod = (p: string | null | undefined): p is string => !!p && /^\d{4}-\d{2}/.test(p)
export const monthLabel = (p: string | null | undefined) => (isPeriod(p) ? `${MN[+p.slice(5, 7) - 1]} ${p.slice(0, 4)}` : 'Backlog')
export const toPeriod = (v: string | null | undefined) => (v && /^\d{4}-\d{2}/.test(v) ? `${v.slice(0, 7)}-01` : null)
export const mParam = (p: string) => p.slice(0, 7)

// the day a piece goes (or went) live: its planned date, or the day it was published
export const dayOf = (i: { publishDate: string | null; status: string; publishedAt: Date | null }) =>
  i.publishDate || (LIVE.includes(i.status) && i.publishedAt ? torontoDay(i.publishedAt) : null)

// weekdays of a month, from today on if it's this month, spread evenly over n items; days in `taken` (already used by
// that type) are left out while there are enough others
export function spreadDays(month: string, n: number, taken?: Set<string>, today = torontoDay()) {
  const y = +month.slice(0, 4), mo = +month.slice(5, 7) - 1, days = new Date(y, mo + 1, 0).getDate()
  let weekdays: string[] = []
  for (let d = 1; d <= days; d++) { const dt = new Date(y, mo, d); if (dt.getDay() % 6) weekdays.push(`${y}-${pad(mo + 1)}-${pad(d)}`) }
  const ahead = weekdays.filter((d) => d >= today); if (ahead.length) weekdays = ahead
  const free = taken?.size ? weekdays.filter((d) => !taken.has(d)) : weekdays
  if (free.length >= n) weekdays = free
  return Array.from({ length: n }, (_, k) => weekdays[Math.min(weekdays.length - 1, Math.floor(((k + 0.5) * weekdays.length) / n))])
}

export const words = (t: string | null | undefined) => (t ? t.trim().split(/\s+/).filter(Boolean).length : 0)
export const pageKeyOf = (u: string | null | undefined) => String(u || '').split('#')[0].split('?')[0].replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase()
export const when = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }) : ''
export const personName = (p: { name: string | null; email: string } | null | undefined) => (p ? p.name?.trim() || p.email.split('@')[0] : '')

// "keyword | title" or "keyword<TAB>title", one per line; blank lines and repeats ignored
export const normKw = (x: string | null | undefined) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim()
export function parsePlanLines(text: string) {
  const seen = new Set<string>(), out: { keyword: string; title: string | null }[] = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const [kw, ...rest] = line.split(/\t|\s\|\s|\|/).map((x) => x.trim())
    if (!kw || seen.has(normKw(kw))) continue
    seen.add(normKw(kw)); out.push({ keyword: kw.slice(0, 200), title: rest.join(' ').trim().slice(0, 200) || null })
  }
  return out
}
