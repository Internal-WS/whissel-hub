// The Claude API writer. Once someone with Content calendar: Sign off approves a planned keyword (the Plan page), it's
// Ready to write; while AI_WRITER=on those are this writer's (ai_status says where it is: writing, written, failed). A loop inside the hub's own server (started from src/instrumentation.ts when AI_WRITER=on)
// takes one every few minutes and has Claude write it in one go with the agency's writing skill (ai-content-creation),
// the way the team does in Claude's app. It checks the client's site and other deliverables for cannibalization first:
// if it finds some, or the keyword shouldn't be written, it flags it for the team and stops. Otherwise it delivers
// through save_article: H1, article, meta title, meta description, URL slug, and the skill's wrapper as team notes.
// The article is saved as the person who approved it (sanitizeDoc + storedArticle, logged as "Name, using Claude API"),
// gets photos from the client's library by their tags and goes to QA1 with the AI check (src/lib/firstDraft.ts). Without
// a matching photo it stays at Writing for the team to add one. A flagged keyword goes back to Planned with the reason. The skills are uploaded with `pnpm ai:skills` (docs/ai-writer.md).
// Spending is capped per day (AI_WRITER_DAILY_USD, Toronto time); every run is kept in ai_runs.
import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import type { BetaContentBlockParam, BetaMessage, BetaMessageParam, BetaToolUnion, BetaUsage } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { and, asc, eq, inArray, ne, or, sql, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { aiRuns, clients, contentItems, strategyBriefs, users } from '@/db/schema'
import { meById, type Me } from './perm'
import { can, itemRights } from './access'
import { SEO_KINDS } from './format'
import { cap, hasIntent, intentLabel, statusLabel, typeOne } from './seo'
import { markdownToDoc, sanitizeDoc, storedArticle } from './article'
import { aiCheck, aiModel, aiReady } from './aiReview'
import { changedFields, logEvent, logEvents } from './events'
import { finishFirstDraft, toHub } from './firstDraft'
import { backToPlan } from './workflow'
import { anthropicOptions, writerMissing } from './writerEnv'
import { writingSkillRef } from './skills'

// what the writer takes: SEO pages and blogs (GBP posts stay with the team), Ready to write with no article yet
export const WRITER_KINDS = SEO_KINDS.filter((k) => k !== 'gbp')
export const WRITER_FROM = ['ready']
export const APP = 'Claude API'
const VIA = `app:${APP}`

export const writerReady = async () => aiReady() && !!(await writingSkillRef())
// what still stops the writer, for the Plan pages and the log (empty when it can run)
export const writerProblems = async () => writerMissing(!!(await writingSkillRef()))
export const dailyCap = () => { const n = Number(process.env.AI_WRITER_DAILY_USD); return Number.isFinite(n) && n > 0 ? n : 25 }
const EVERY_MIN = () => { const n = Number(process.env.AI_WRITER_EVERY_MIN); return Number.isFinite(n) && n >= 1 ? n : 3 }
const EFFORT = () => (['low', 'medium', 'high', 'xhigh', 'max'].includes(process.env.AI_WRITER_EFFORT ?? '') ? process.env.AI_WRITER_EFFORT : 'high') as 'low' | 'medium' | 'high' | 'xhigh' | 'max'
const MAX_RUNS = 3 // tries per keyword when the API itself is busy or down

// a reason to stop that the team should read (anything else is logged and shown as a short message)
class Stop extends Error { constructor(msg: string, readonly outcome: 'flagged' | 'failed' = 'failed') { super(msg) } }

let anthropic: Anthropic | null = null
const api = () => (anthropic ??= new Anthropic(anthropicOptions()))

// ───────────────────────────── cost (an estimate from the usage the API reports; the Console has the real bill)
// $ per million tokens. Anything else (a fallback model) is priced like Claude Opus 5, which costs more, so the cap holds.
const PRICES: Record<string, { in: number; out: number; read: number; write: number }> = {
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2, write: 5 },
}
const OTHER = { in: 5, out: 25, read: 0.5, write: 6.25 }
const WEB_SEARCH = 10 / 1000 // $ per search

type Tally = { model: string | null; input: number; output: number; read: number; write: number; searches: number; cost: number }
function count(t: Tally, model: string, u: BetaUsage) {
  const p = PRICES[model] ?? OTHER
  const input = u.input_tokens ?? 0, output = u.output_tokens ?? 0, read = u.cache_read_input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0
  const searches = u.server_tool_use?.web_search_requests ?? 0
  t.model = model; t.input += input; t.output += output; t.read += read; t.write += write; t.searches += searches
  t.cost += (input * p.in + output * p.out + read * p.read + write * p.write) / 1e6 + searches * WEB_SEARCH
}

// what's been spent today, Toronto time
export async function spentToday() {
  const [r] = await db.select({ usd: sql<string>`coalesce(sum(${aiRuns.costUsd}), 0)` }).from(aiRuns)
    .where(sql`${aiRuns.startedAt} >= (date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto')`)
  return Number(r?.usd ?? 0)
}

// ───────────────────────────── the conversation
const SYSTEM = `You write SEO content for Whissel Strategies, a digital marketing agency, for its clients' websites. You work on your own: nobody reads your messages until the work is saved, so never ask questions or wait for answers. Decide and carry on.

Work exactly as the agency's ai-content-creation skill says, from research to the finished article, in one go. Read the skill's instructions before you start and follow them strictly. Use web search and web fetch for the research the skills ask for, and to read the client's own website.

Two tools of ours:
- flag_for_team: stop and hand the keyword back to the team. Use it when you find cannibalization with the client's existing pages or deliverables, when the keyword doesn't fit the client's business, or when something the skills need is missing and can't be found. Explain the problem in a few plain sentences and name the overlapping pages.
- save_article: deliver the finished article. Only once it's final. The skill's wrapper (keywords, schema recommendations, entity summary, editor notes and the rest) goes in its team_notes, never in the article.

The article goes into the agency's hub, which adds the photos itself from the client's own photo library. So: no images or image placeholders in the article; the headline goes in h1, not in the article; the article is ordinary Markdown with ## for sections and ### for sub-sections. Write in Canadian English unless the client's site uses another language or spelling.`

const ArticleInput = z.object({
  h1: z.string().trim().min(3).max(300),
  article_markdown: z.string().trim().min(200).max(400_000),
  meta_title: z.string().trim().min(3).max(300),
  meta_description: z.string().trim().min(20).max(1000),
  url_slug: z.string().trim().min(1).max(200),
  team_notes: z.array(z.string().trim().max(20_000)).max(20).optional(),
})

// a team note in the History holds up to 2,000 characters (as the connector's add_note): longer ones are split at
// line breaks, or hard when one line is still too long
const NOTE_MAX = 2000
export function noteChunks(notes: string[]): string[] {
  const out: string[] = []
  for (const note of notes.map((n) => n.trim()).filter(Boolean)) {
    let cur = ''
    for (const piece of note.split(/(?<=\n)/)) {
      for (let p = piece; p; p = p.slice(NOTE_MAX)) {
        const part = p.slice(0, NOTE_MAX)
        if (cur && cur.length + part.length > NOTE_MAX) { out.push(cur.trim()); cur = '' }
        cur += part
      }
    }
    if (cur.trim()) out.push(cur.trim())
  }
  return out
}
const FlagInput = z.object({ reason: z.string().trim().min(3).max(4000), pages: z.array(z.string().max(500)).max(50).optional() })

const TOOLS: BetaToolUnion[] = [
  { type: 'code_execution_20260521', name: 'code_execution' },
  { type: 'web_search_20260318', name: 'web_search', max_uses: 20 },
  { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 30 },
  {
    name: 'flag_for_team', eager_input_streaming: true,
    description: 'Stop without writing and hand the keyword back to the agency team, with the reason (for example cannibalization with existing pages). Nothing is saved after this.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['reason'],
      properties: {
        reason: { type: 'string', description: 'What the problem is, in a few plain sentences, for the team' },
        pages: { type: 'array', items: { type: 'string' }, description: 'The overlapping pages or deliverables: URLs or keywords' },
      },
    },
  },
  {
    name: 'save_article', eager_input_streaming: true,
    description: 'Deliver the finished article to the agency hub. Call it once, with the final version.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['h1', 'article_markdown', 'meta_title', 'meta_description', 'url_slug'],
      properties: {
        h1: { type: 'string', description: 'The headline at the top of the page' },
        article_markdown: { type: 'string', description: 'The whole article without the headline: ordinary Markdown, ## for sections, ### for sub-sections, no images' },
        meta_title: { type: 'string' },
        meta_description: { type: 'string' },
        url_slug: { type: 'string', description: 'Lowercase words joined by hyphens' },
        team_notes: {
          type: 'array', items: { type: 'string' },
          description: 'Notes for the agency team, saved in the deliverable’s History (clients never see them): the skill’s wrapper, one block per note, each starting with its title (keywords, schema recommendations, entity summary, change summary, editor notes). Plain text, never in the article.',
        },
      },
    },
  },
]

type Skill = { type: 'custom'; skill_id: string; version: string }
type Chat = { messages: BetaMessageParam[]; container: string | null; tally: Tally; skill: Skill }

// one turn: send, and keep resending while the API pauses a long turn (server tools); returns the last response
async function turn(chat: Chat): Promise<BetaMessage> {
  for (let i = 0; i < 10; i++) {
    const res = await api().beta.messages.stream({
      model: aiModel(), max_tokens: 64000, system: SYSTEM, messages: chat.messages, tools: TOOLS,
      container: chat.container ? { id: chat.container, skills: [chat.skill] } : { skills: [chat.skill] },
      output_config: { effort: EFFORT() },
      cache_control: { type: 'ephemeral' }, // the history is resent on every step, so it's read from the cache
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', // if the model declines, the API tries another
    }).finalMessage()
    count(chat.tally, res.model, res.usage)
    if (res.container?.id) chat.container = res.container.id
    chat.messages.push({ role: 'assistant', content: res.content as BetaContentBlockParam[] })
    if (res.stop_reason === 'pause_turn') continue
    if (res.stop_reason === 'refusal') throw new Stop('Claude declined to write this one. Write it by hand on the Content writing page.')
    if (res.stop_reason === 'max_tokens') throw new Stop('Claude’s answer was cut off before it finished. Retry it, or write it by hand.')
    return res
  }
  throw new Stop('Claude kept going without finishing. Retry it, or write it by hand.')
}

const ours = (res: BetaMessage) => res.content.flatMap((b) => (b.type === 'tool_use' && ['flag_for_team', 'save_article'].includes(b.name) ? [b] : []))

type Done = { kind: 'flag'; reason: string; pages: string[] } | { kind: 'article'; a: z.infer<typeof ArticleInput> }

// after a turn: did Claude call one of our tools? A malformed call gets one chance to fix it.
async function settle(chat: Chat, res: BetaMessage, tries = 2): Promise<Done | null> {
  const calls = ours(res)
  if (!calls.length) return null
  const flag = calls.find((c) => c.name === 'flag_for_team')
  if (flag) {
    const f = FlagInput.safeParse(flag.input)
    return { kind: 'flag', reason: f.success ? f.data.reason : 'Claude stopped and handed it back without a reason.', pages: f.success ? f.data.pages ?? [] : [] }
  }
  const call = calls[0], a = ArticleInput.safeParse(call.input)
  if (a.success) return { kind: 'article', a: a.data }
  if (tries <= 0) throw new Stop('Claude couldn’t deliver the article in the right shape. Retry it, or write it by hand.')
  chat.messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, is_error: true, content: `Not saved: ${a.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}. Call save_article again with every field filled in.` }] })
  return settle(chat, await turn(chat), tries - 1)
}

// ───────────────────────────── one keyword
type Item = typeof contentItems.$inferSelect
type Client = typeof clients.$inferSelect

async function prompt(it: Item, c: Client) {
  const type = cap(typeOne(c, it.kind))
  const [brief] = await db.select({ body: strategyBriefs.body }).from(strategyBriefs).where(eq(strategyBriefs.clientId, c.id))
  const others = await db.select({ kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, h1: contentItems.h1, slug: contentItems.urlSlug, live: contentItems.liveUrl, period: contentItems.period })
    .from(contentItems).where(and(eq(contentItems.clientId, c.id), ne(contentItems.id, it.id), inArray(contentItems.kind, WRITER_KINDS))).limit(600)
  const list = others.filter((o) => o.keyword || o.title).map((o) => `- ${[o.keyword, o.h1 || o.title, cap(typeOne(c, o.kind)), statusLabel(o.status, o.kind), o.live || (o.slug ? `/${o.slug}` : ''), o.period?.slice(0, 7)].filter(Boolean).join(' | ')}`)
  return [
    'Use the ai-content-creation skill to write the full piece for this keyword:',
    it.keyword || it.title || '',
    ...(hasIntent(it.kind) && it.intent ? [`Intent: ${intentLabel(it.intent)}`] : []), // blogs only, chosen with the client when it was planned
    type,
    `Client: ${c.name}${c.website ? ` (${c.website})` : ''}`,
    ...(it.title && it.keyword ? [`Working title: ${it.title}`] : []),
    ...(it.category ? [`Category: ${it.category}`] : []),
    ...(it.body?.trim() ? ['', 'Notes from the team for this one:', it.body.trim()] : []),
    '',
    it.aiForce
      ? `Note: the team already checked this keyword against the client’s other pages${it.aiNote ? ` (Claude flagged it before: “${it.aiNote}”)` : ''} and wants it written anyway. Take an angle that doesn’t compete with those pages, and don’t flag it for cannibalization again.`
      : 'Note: check for cannibalization please, against the client’s website and the deliverables below. If cannibalization is detected, don’t proceed: call flag_for_team.',
    '',
    `The client’s other deliverables in the agency hub (keyword | headline | type | status | page | month):`,
    ...(list.length ? list : ['(none yet)']),
    ...(brief?.body?.trim() ? ['', 'The client’s strategy, in short:', brief.body.trim()] : []),
    '',
    'Note: Strictly follow all the instructions in the skill before delivering a final output.',
    '',
    'When it’s final, deliver it with save_article: the H1, the article, the meta title, the meta description and the URL slug, with the skill’s wrapper (keywords, schema recommendations, entity summary, editor notes) in team_notes.',
  ].join('\n')
}

async function writeOne(it: Item, me: Me, c: Client, tally: Tally): Promise<{ outcome: 'written' | 'flagged'; note: string | null }> {
  const ref = await writingSkillRef()
  if (!ref) throw new Stop('No writing skill is chosen. A super admin picks one in Agency Hub → Claude skills.')
  const chat: Chat = { messages: [{ role: 'user', content: await prompt(it, c) }], container: null, tally, skill: { type: 'custom', skill_id: ref.skill_id, version: ref.version } }
  // the whole piece in one go (or a flag)
  let done = await settle(chat, await turn(chat))
  if (!done) {
    chat.messages.push({ role: 'user', content: 'Deliver it now: call save_article with the final H1, article, meta title, meta description and URL slug, and the team notes.' })
    done = await settle(chat, await turn(chat))
  }
  if (!done) throw new Stop('Claude finished without delivering the article. Retry it, or write it by hand.')
  if (done.kind === 'flag') {
    const note = [done.reason, ...(done.pages.length ? [`Overlaps with: ${done.pages.join(', ')}`] : [])].join('\n')
    throw new Stop(note, 'flagged')
  }

  // save it, the same way the connector does, as long as nobody started writing it in the hub meanwhile
  const a = done.a, scope = { clientId: it.clientId, itemId: it.id }, hub = toHub(a.article_markdown, scope)
  const article = storedArticle(sanitizeDoc(markdownToDoc(hub.md), scope))
  if (!article.content?.trim()) throw new Stop('Claude’s article came back empty. Retry it, or write it by hand.')
  const f: Partial<typeof contentItems.$inferInsert> = {
    ...article, h1: a.h1 || hub.title, metaTitle: a.meta_title, metaDescription: a.meta_description,
    urlSlug: a.url_slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || null,
  }
  const [ok] = await db.update(contentItems).set({ ...f, updatedAt: new Date() })
    .where(and(eq(contentItems.id, it.id), inArray(contentItems.status, WRITER_FROM), or(isNull(contentItems.content), eq(contentItems.content, ''))))
    .returning({ id: contentItems.id })
  if (!ok) throw new Stop('Not saved: someone wrote or moved it in the hub while Claude was writing it.')
  await logEvent(db, { itemId: it.id, type: 'edited', byUser: me.id, via: APP, fields: changedFields(it.kind, it, f) })
  const notes = noteChunks(a.team_notes ?? [])
  if (notes.length) await logEvents(db, notes.map((note) => ({ itemId: it.id, type: 'note', byUser: me.id, via: APP, note })))

  const fin = await finishFirstDraft(me, it.id, VIA, APP)
  if (fin.sent) await aiCheck(db, it.id, null).catch((e) => { console.error('[writer] the AI check failed', e); Sentry.captureException(e) })
  return { outcome: 'written', note: fin.sent ? null : fin.notSent }
}

// the person who approved it, if they can still do it: the article is saved as them
async function approver(it: Item): Promise<Me> {
  if (!it.approvedBy) throw new Stop('Nobody approved it. Approve it again on the Plan tab.')
  const [u] = await db.select({ sv: users.sessionVersion }).from(users).where(eq(users.id, it.approvedBy))
  const me = u ? await meById(it.approvedBy, u.sv) : null
  if (!me?.agencyRole) throw new Stop('The person who approved it can’t sign in any more. Approve it again on the Plan tab.')
  if (!can(me, 'calendar', 'signoff') || !itemRights(me, it.kind, it.status).edit) throw new Stop('The person who approved it no longer has the access to (Content calendar: Sign off, and Edit on this kind of deliverable). Approve it again on the Plan tab.')
  return me
}

const transient = (e: unknown) => e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError
  || (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 503))

// ───────────────────────────── the queue (Ready to write, not failed or being written)

// the API's own reason, for the team (it never holds the key): ": This API key is not scoped to a workspace…"
const apiReason = (e: InstanceType<typeof Anthropic.APIError>) => {
  const m = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message
  return typeof m === 'string' && m.trim() ? `: ${m.trim().slice(0, 300)}` : ''
}

// take the next keyword that's Ready to write, so no other run picks it up
async function claim(): Promise<Item | null> {
  const next = db.select({ id: contentItems.id }).from(contentItems)
    .where(and(inArray(contentItems.status, WRITER_FROM), or(isNull(contentItems.aiStatus), eq(contentItems.aiStatus, 'queued')), inArray(contentItems.kind, WRITER_KINDS),
      or(isNull(contentItems.content), eq(contentItems.content, '')),
      // paused or lost clients' keywords wait in the queue untouched until the client is active again
      sql`exists (select 1 from ${clients} where ${clients.id} = ${contentItems.clientId} and ${clients.active})`))
    .orderBy(asc(contentItems.approvedAt)).limit(1).for('update', { skipLocked: true })
  const [it] = await db.update(contentItems).set({ aiStatus: 'writing' }).where(sql`${contentItems.id} = (${next})`).returning()
  return it ?? null
}

// write the next queued keyword, if there's one and today's spending allows it. Returns what happened, for the log.
export async function writeNext(): Promise<string> {
  if (!(await writerReady())) return 'not set up'
  const spent = await spentToday()
  if (spent >= dailyCap()) return `daily cap reached ($${spent.toFixed(2)} of $${dailyCap()})`
  const it = await claim()
  if (!it) return 'nothing queued'
  const [c] = await db.select().from(clients).where(eq(clients.id, it.clientId))
  const tally: Tally = { model: null, input: 0, output: 0, read: 0, write: 0, searches: 0, cost: 0 }
  const [run] = await db.insert(aiRuns).values({ itemId: it.id, clientId: it.clientId, byUser: it.approvedBy }).returning({ id: aiRuns.id })
  let outcome: 'written' | 'flagged' | 'failed' = 'failed', note: string | null = null, status: string | null = 'failed'
  try {
    if (!c?.active) throw new Stop('The client is paused or lost.')
    const me = await approver(it)
    const r = await writeOne(it, me, c, tally)
    outcome = r.outcome; note = r.note; status = 'written'
  } catch (e) {
    if (e instanceof Stop) { outcome = e.outcome; note = e.message; status = e.outcome }
    else if (transient(e) && (await db.$count(aiRuns, eq(aiRuns.itemId, it.id))) < MAX_RUNS) {
      note = 'The Claude API was busy or unreachable; it’s back in the queue.'; status = null
    } else {
      console.error('[writer] writing failed', e)
      Sentry.captureException(e)
      note = e instanceof Anthropic.APIError ? `The Claude API refused the request (${e.status ?? 'no status'})${apiReason(e)}. A super admin can check the server log.` : 'Something went wrong while writing it. A super admin can check the server log.'
    }
  }
  await db.update(aiRuns).set({
    outcome, note, finishedAt: new Date(), model: tally.model, inputTokens: tally.input, outputTokens: tally.output,
    cacheReadTokens: tally.read, cacheWriteTokens: tally.write, webSearches: tally.searches, costUsd: tally.cost.toFixed(4),
  }).where(eq(aiRuns.id, run.id))
  // flagged: back to Planned with the reason; failed: stays Ready to write with the reason (Retry, or write it by hand)
  if (outcome === 'flagged') await backToPlan(it.approvedBy ? { id: it.approvedBy } : null, [it.id], VIA, { note: note ?? 'Flagged by Claude.', fromWriter: true })
  else await db.update(contentItems).set({ aiStatus: status, aiNote: note }).where(eq(contentItems.id, it.id))
  if (outcome !== 'written' && status) await logEvent(db, { itemId: it.id, type: outcome === 'flagged' ? 'ai_flagged' : 'ai_failed', byUser: it.approvedBy, via: APP, note })
  return `${c?.name ?? 'client'} · ${it.keyword ?? it.title}: ${status ?? 'back in the queue'}${note ? ` (${note.split('\n')[0]})` : ''} · ~$${tally.cost.toFixed(2)}`
}

// the loop, once per server. Anything left at 'writing' when the server starts was cut off by a restart.
export function startWriter() {
  const g = globalThis as unknown as { aiWriter?: boolean }
  if (g.aiWriter) return
  g.aiWriter = true
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const r = await writeNext()
      if (!['nothing queued', 'not set up'].includes(r)) console.log(`[writer] ${r}`)
    } catch (e) { console.error('[writer] the queue failed', e); Sentry.captureException(e) } finally { busy = false }
  }
  void (async () => {
    try {
      await db.update(contentItems).set({ aiStatus: 'failed', aiNote: 'Stopped part way: the hub restarted while Claude was writing it. Retry it.' }).where(eq(contentItems.aiStatus, 'writing'))
      await db.update(aiRuns).set({ outcome: 'failed', note: 'The hub restarted', finishedAt: new Date() }).where(eq(aiRuns.outcome, 'running'))
    } catch (e) { console.error('[writer] could not tidy up', e) }
    const missing = await writerProblems().catch(() => ['(could not read the writing skill)'])
    console.log(`[writer] on: every ${EVERY_MIN()} min, up to $${dailyCap()} a day${missing.length ? ` (not set up, still needed: ${missing.join(', ')})` : ''}`)
    setTimeout(tick, 30_000)
    setInterval(tick, EVERY_MIN() * 60_000)
  })()
}
