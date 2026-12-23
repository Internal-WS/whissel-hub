// The AI check. Two steps, both with Claude:
// 1. The "AI checker" button on a client's Strategy tab turns the full strategy into a short brief (strategy_briefs).
// 2. When a deliverable is sent to QA1 (or someone presses "Check with AI"), Claude reads it next to that brief and
//    either says "verified" or leaves notes (ai_reviews).
// Reading the short brief instead of the full strategy keeps each check cheap. Needs ANTHROPIC_API_KEY in .env;
// AI_MODEL can name another model. Everything here is team only: the portal never reads these tables.
import { createHash } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { asc, desc, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../db/schema'
import { aiReviews, clients, contentItems, strategyBriefs, strategySections } from '../db/schema'
import { KIND_LABEL } from './format'
import { anthropicOptions, apiKey } from './writerEnv'

type Db = PostgresJsDatabase<typeof schema>
type Item = typeof contentItems.$inferSelect

export const aiModel = () => process.env.AI_MODEL || 'claude-opus-5-5'
export const aiReady = () => !!apiKey()
// a problem worth showing as is (anything else is an API error, logged and shown as a short message)
export class AiError extends Error {}

let anthropic: Anthropic | null = null
const api = () => (anthropic ??= new Anthropic(anthropicOptions()))
// if the model declines, the API retries on a fallback model in the same call
const fallback = () => ({ betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const })
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')

// ───────────────────────────── step 1: the short strategy brief

const BRIEF = `You turn a client's full SEO strategy into a short brief that a reviewer uses to check each blog, page or Google Business post before it goes out.
Keep everything a reviewer needs to spot a deliverable that goes against the strategy, and drop the rest (research process, competitor detail, charts, history).
Write Markdown with these sections, skipping any the strategy says nothing about:
## Business: name, what they sell, services and products, prices or facts they stand by
## Locations: cities and areas they serve, and any they don't
## Audience
## Voice and tone
## Calls to action: what readers should do, phone numbers or pages to send them to
## Keywords and pages: every target keyword and the page or content type it belongs to, as a compact list (keyword → page). Keep all of them.
## Rules: anything the strategy says to always or never do
Use only what the strategy says. Plain Canadian English, short lines, no introduction. Aim for under 2,000 words.`

async function loadStrategy(db: Db, clientId: string) {
  const sections = await db.select({ title: strategySections.title, body: strategySections.body }).from(strategySections)
    .where(eq(strategySections.clientId, clientId)).orderBy(asc(strategySections.position))
  return { sections, hash: sha(sections) }
}

export async function strategyHash(db: Db, clientId: string) { return (await loadStrategy(db, clientId)).hash }

// make (or remake) a client's brief from their strategy and save it
export async function makeBrief(db: Db, clientId: string, by: string | null) {
  if (!aiReady()) throw new AiError('The AI checker isn’t set up: add ANTHROPIC_API_KEY to .env.')
  const [c] = await db.select().from(clients).where(eq(clients.id, clientId))
  if (!c) throw new AiError('That client no longer exists.')
  const { sections, hash } = await loadStrategy(db, clientId)
  if (!sections.some((s) => s.body.trim())) throw new AiError(`${c.name} has no strategy in the hub yet.`)
  const res = await api().beta.messages.create({
    model: aiModel(), max_tokens: 16000, ...fallback(),
    output_config: { effort: 'medium' }, // made once per strategy, so it's worth a careful read
    system: BRIEF,
    messages: [{ role: 'user', content: `Client: ${c.name}${c.website ? ` (${c.website})` : ''}\n\n<strategy>\n${sections.map((s) => `## ${s.title}\n\n${s.body.trim()}`).join('\n\n')}\n</strategy>` }],
  })
  if (res.stop_reason === 'refusal') throw new AiError('The AI declined to summarise this strategy.')
  if (res.stop_reason === 'max_tokens') throw new AiError('The brief came back cut off. Try again.')
  const body = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim()
  if (!body) throw new AiError('The AI came back empty. Try again.')
  const row = { body, sourceHash: hash, updatedAt: new Date(), updatedBy: by, editedByHand: false }
  await db.insert(strategyBriefs).values({ clientId, ...row }).onConflictDoUpdate({ target: strategyBriefs.clientId, set: row })
  return body
}

// ───────────────────────────── step 2: checking a deliverable against the brief

const Result = z.object({
  verdict: z.enum(['verified', 'issues']),
  notes: z.array(z.object({ level: z.enum(['fix', 'check']), note: z.string() })),
})

const CHECK = `You check SEO deliverables for Whissel Strategies, a marketing agency, before they go to the client.
You get a brief of the client's SEO strategy, then one deliverable (a blog, landing page, location page, Google Business post and so on).
Flag only real problems, such as:
- it targets a different keyword, service, product or location than the brief or its own target search says
- it names services, products, locations, prices or facts the brief contradicts, or gets the business name wrong
- it misses the audience, tone or calls to action the brief asks for
- the target search is missing from the title, the H1 (when there is one), the meta title or the first paragraph, or the meta title / description is badly off length (about 60 / 155 characters)
- it targets a keyword the brief gives to a different page
Don't comment on style, grammar or small wording choices unless they break the brief. Don't invent rules the brief doesn't have.
Level "fix" = it must change before it goes out. Level "check" = a person should look at it.
Each note is one or two short sentences in plain Canadian English, saying what is wrong and where.
If nothing is wrong, answer verdict "verified" with no notes. If there is any note, the verdict is "issues".`

// the text a reviewer would read for this deliverable; empty = nothing to check yet
export const itemText = (i: Item) => (i.kind === 'gbp' ? i.body : i.content)?.trim() ?? ''
// changes whenever anything the AI looks at changes, so the same work isn't checked twice
// (images don't count: the check reads text, so adding or swapping an image doesn't make a check out of date)
const noImages = (t: string | null) => t?.replace(/!\[[^\]]*\]\([^)\s]*\)\n*/g, '').trim() ?? null
// (the H1 only counts when there is one, so checks made before it existed stay up to date)
export const reviewHash = (i: Item) => sha([i.kind, i.keyword, i.title, i.metaTitle, i.metaDescription, i.urlSlug, i.body, noImages(i.content), i.cta, i.linkedUrl, ...(i.h1 ? [i.h1] : [])])

function describe(i: Item) {
  const lines = [
    `Type: ${KIND_LABEL[i.kind] ?? i.kind}`,
    i.keyword && `Target search: ${i.keyword}`,
    i.title && `Title: ${i.title}`,
    i.h1 && `H1 (the headline at the top of the page): ${i.h1}`,
    i.category && `Category: ${i.category}`,
    i.metaTitle && `Meta title (${i.metaTitle.length} characters): ${i.metaTitle}`,
    i.metaDescription && `Meta description (${i.metaDescription.length} characters): ${i.metaDescription}`,
    i.urlSlug && `URL slug: ${i.urlSlug}`,
    i.cta && `Call to action: ${i.cta}`,
    i.linkedUrl && `Links to: ${i.linkedUrl}`,
    i.kind !== 'gbp' && i.body && `Brief for the writer:\n${i.body}`,
  ].filter(Boolean)
  return `${lines.join('\n')}\n\n<deliverable>\n${itemText(i)}\n</deliverable>`
}

// check one deliverable and save the result. Makes the client's brief first if it has none.
export async function aiCheck(db: Db, itemId: string, requestedBy: string | null = null) {
  if (!aiReady()) throw new AiError('The AI check isn’t set up: add ANTHROPIC_API_KEY to .env.')
  const [row] = await db.select({ i: contentItems, c: clients }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).where(eq(contentItems.id, itemId))
  if (!row) throw new AiError('That deliverable no longer exists.')
  const { i, c } = row
  if (!itemText(i)) throw new AiError('There’s no text to check yet.')
  const [b] = await db.select({ body: strategyBriefs.body }).from(strategyBriefs).where(eq(strategyBriefs.clientId, c.id))
  const brief = b?.body ?? await makeBrief(db, c.id, null)

  const res = await api().beta.messages.parse({
    model: aiModel(), max_tokens: 8000, ...fallback(),
    output_config: { effort: 'low', format: betaZodOutputFormat(Result) }, // a quick comparison: think less, pay less
    system: [{ type: 'text', text: CHECK }, { type: 'text', text: `Client: ${c.name}${c.website ? ` (${c.website})` : ''}\n\n<brief>\n${brief}\n</brief>`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: describe(i) }],
  })
  if (res.stop_reason === 'refusal') throw new AiError('The AI declined to check this one.')
  if (res.stop_reason === 'max_tokens' || !res.parsed_output) throw new AiError('The AI’s answer came back incomplete. Try again.')
  const notes = res.parsed_output.notes.map((n) => ({ level: n.level, note: n.note.trim() })).filter((n) => n.note)
  const [saved] = await db.insert(aiReviews).values({
    itemId: i.id, clientId: c.id, verdict: notes.length ? 'issues' : 'verified', notes,
    contentHash: reviewHash(i), model: res.model, requestedBy,
  }).returning()
  return saved
}

// the latest check of one deliverable
export async function lastAiReview(db: Db, itemId: string) {
  const [r] = await db.select().from(aiReviews).where(eq(aiReviews.itemId, itemId)).orderBy(desc(aiReviews.createdAt)).limit(1)
  return r ?? null
}
