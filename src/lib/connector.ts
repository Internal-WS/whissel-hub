// The tools Claude and Grok get through the hub's connector (/mcp, docs/connector.md). Each request comes from one person
// (src/lib/oauth.ts), and every tool checks their page access the way the hub's own pages and actions do:
// - the connector itself (Claude and Grok connector): View to read, Edit to save anything
// - then the page the work belongs to: itemRights for deliverables, Content calendar to plan, Publishing for live links
// Bots can't pass QA, approve or publish to websites; a finished first draft goes to QA1 (src/lib/firstDraft.ts). What they save shows in the History as
// "Name, using Claude". SEO deliverables only: the Marketing Hub stays out for now.
import 'server-only'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { and, asc, desc, eq, ilike, inArray, isNull, max, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { approvals, clients, contentImages, contentItems, imageTags, libraryImages, libraryImageTags, qaReviews, users, type ContentType } from '@/db/schema'
import { can, itemPage, itemRights, type Me } from './perm'
import { PAGES } from './access'
import { KIND_LABEL, SEO_KINDS, cleanUrl } from './format'
import { INDEX_LABEL, INTENTS, KIND_PATH, SUBMIT_FROM, cleanIntent, hasIntent, intentLabel, itemHref, normKw, personName, qaStage, statusLabel, typesFor, words } from './seo'
import { headingsOut, markdownToDoc, sanitizeDoc, storedArticle } from './article'
import { WorkflowError, aiCheckSoon, backToPlan, moveItem, startWriting } from './workflow'
import { finishFirstDraft, toHub, type Finished } from './firstDraft'
import { changedFields, fieldLabel, logEvent, logEvents } from './events'
import { hubBase } from './oauth'
import { WRITER_KINDS } from './aiWriter'
import { writingPrompt, type PromptItem } from './writingPrompt'
import { teamStrategy } from './docflow'
import { ImageError, cleanFileName, libraryTagId, libraryUrl, saveLibraryFile, sha256 } from './library'
import { archiveLibraryImage } from './imageMatch'
import { hiddenIdsFor, notHidden, seesClient } from './hidden'
import { LinkError, directUrl, downloadImage as download, imageProblem, type DownloadOptions } from './remoteImage'

class Refused extends Error {}
function no(msg: string): never { throw new Refused(msg) }

type Out = { content: { type: 'text'; text: string }[]; isError?: boolean }
// a tool's answer as JSON text; a rule it breaks comes back as a plain message, anything else as a general one
async function run(fn: () => Promise<unknown>): Promise<Out> {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await fn(), null, 1) }] }
  } catch (e) {
    if (e instanceof Refused || e instanceof WorkflowError) return { content: [{ type: 'text', text: e.message }], isError: true }
    console.error('[connector] a tool failed', e)
    Sentry.captureException(e)
    return { content: [{ type: 'text', text: 'Something went wrong in the hub. Try again in a minute; if it keeps happening, tell a Whissel super admin.' }], isError: true }
  }
}

const STAGES: Record<string, string[]> = {
  to_write: SUBMIT_FROM, in_qa: ['peer_qa', 'internal_qa', 'final_qa'], with_client: ['client_review'], approved: ['approved', 'scheduled'], live: ['published', 'optimized'],
}
const READY = ['approved', 'scheduled', 'published', 'optimized']
const SEES_WORK = ['clients', 'calendar', 'content', 'gbp', 'qa', 'approvals', 'publishing'] as const
const pageLabel = (key: string) => PAGES.find((p) => p.key === key)?.label ?? key
const link = (it: { id: string; kind: string }) => `${hubBase()}${itemHref(it)}`
const month = (period: string | null) => period?.slice(0, 7) ?? null
const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const id = z.string().max(64).describe('The deliverable’s id, from list_deliverables')

type ClientRow = { id: string; slug: string; name: string; website: string | null; contentTypes: ContentType[] }
// the Content writing page's prompt for a deliverable (src/lib/writingPrompt.ts: the same function the page uses)
const promptFor = (it: Omit<PromptItem, 'client' | 'website' | 'contentTypes'>, c: Pick<ClientRow, 'name' | 'website' | 'contentTypes'>) =>
  writingPrompt({ id: it.id, kind: it.kind, keyword: it.keyword, title: it.title, intent: it.intent, client: c.name, website: c.website, contentTypes: c.contentTypes })

const INSTRUCTIONS = `Whissel Hub is Whissel Strategies' workspace for clients' SEO deliverables (blogs, service, location and other pages, GBP posts). You're working as the person who connected you, with their access.
- The writing queue: list_queue gives every keyword the team approved for writing, across clients, oldest first. Write those in that order. Before writing, call get_deliverable and follow writing_prompt. If it is null, say so in a note on the item. If one has cannibalization or can't be written, call flag_keyword with the reason instead (it goes back to the team). Saving one with save_draft takes it out of the queue.
- Before writing for a client, read their strategy and follow it. If a keyword conflicts with it, flag the keyword with the reason. get_client_strategy reads it (all of it, or one section).
- Finding other work: list_clients, then list_deliverables (stage "to_write" is what needs writing), then get_deliverable for the keyword, the writing prompt, brief, QA or client feedback and the current article.
- Saving work: save_draft puts the H1 (the headline), the article (ordinary Markdown: ## for sections, ### for sub-sections, without the H1), meta title, meta description and URL slug on a deliverable while it's with the writer. Once a first draft has all of those, the hub adds photos from the client's own library (chosen by their tags) and sends it to QA1; if no photo matches, it stays at Writing for the person to add one. Work sent back by QA or the client isn't sent on: the person does that.
- After it's live: save_live_url, and record_indexing once you've checked Google.
- add_note leaves a team-only note in the deliverable's History; add_deliverables adds planned work to a month.
- The image library: list_client_images shows a client's photos and tags. add_client_images saves photos from links the person gives you (image files, Google Drive or Dropbox file links) as the hub's own copies; update_client_image and tag_client_images change their names, alt text and tags (the hub picks photos for drafts by their tags). delete_client_image deletes one: ask the person to confirm first.
- You can't pass QA, approve or publish to websites, and drafts only use photos from the client's library. Everything you save is marked as done through you in the History. Clients never see the History or notes.`

// the hub's tools for one person, as one MCP server. `app` is "Claude", "Grok" or the app's host.
// `opts` is for the tests only (the route never passes it): download settings, such as a test server's certificate.
export function hubServer(me: Me, app: string, opts: { download?: DownloadOptions } = {}) {
  const server = new McpServer({ name: 'whissel-hub', title: 'Whissel Hub', version: '1.0.0' }, { instructions: INSTRUCTIONS })
  const via = `app:${app}`

  function needs(level: 'view' | 'edit') {
    if (can(me, 'connector', level)) return
    no(level === 'edit' ? 'Your connector access is View, so I can read the hub but not change anything. A super admin can change it in Page access.' : 'Your login can’t use the connector. A super admin can turn it on in Page access.')
  }

  async function clientBy(ref: string): Promise<ClientRow> {
    const r = ref.trim().toLowerCase()
    if (!r) no('Say which client (its slug or name).')
    const all = (await db.select({ id: clients.id, slug: clients.slug, name: clients.name, website: clients.website, contentTypes: clients.contentTypes, privateTo: clients.privateTo }).from(clients).where(eq(clients.active, true)))
      .filter((c) => seesClient(c, me.id))
    const exact = all.find((c) => c.slug.toLowerCase() === r || c.name.toLowerCase() === r)
    if (exact) return exact
    const some = all.filter((c) => c.name.toLowerCase().includes(r) || c.slug.toLowerCase().includes(r))
    if (some.length === 1) return some[0]
    no(some.length ? `More than one client matches “${ref}”: ${some.map((c) => `${c.name} (${c.slug})`).join(', ')}. Use the slug.` : `No active client matches “${ref}”. list_clients shows them all.`)
  }

  // a type by its key ("blog"), its address ("blogs") or its name ("Blogs", or the client's own name for it)
  function kindBy(type: string, c: ClientRow, own: boolean): string {
    const s = type.trim().toLowerCase(), mine = typesFor(c, 'seo')
    const pool = own ? mine.map((t) => t.kind) : SEO_KINDS
    const hit = pool.find((k) => {
      const t = mine.find((x) => x.kind === k)
      return [k, KIND_PATH[k], KIND_LABEL[k], t?.label, t?.one, t?.short].some((n) => n && n.toLowerCase() === s)
    })
    if (hit) return hit
    no(`${c.name} has no type called “${type}”. Its types: ${mine.map((t) => `${t.kind} (${t.label})`).join(', ') || 'none set up yet'}.`)
  }
  const typeName = (c: ClientRow, kind: string) => typesFor(c, 'seo').find((t) => t.kind === kind)?.label ?? KIND_LABEL[kind] ?? kind

  // a deliverable this person can open (one they can't is "not found", as in the hub)
  async function item(itemId: string) {
    if (!z.uuid().safeParse(itemId).success) no('That isn’t a deliverable id. list_deliverables gives each one’s id.')
    const [row] = await db.select({ it: contentItems, client: { id: clients.id, slug: clients.slug, name: clients.name, website: clients.website, contentTypes: clients.contentTypes, active: clients.active, privateTo: clients.privateTo } })
      .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).where(eq(contentItems.id, itemId)).limit(1)
    if (!row || !seesClient(row.client, me.id) || !SEO_KINDS.includes(row.it.kind) || !itemRights(me, row.it.kind, row.it.status).open) no('No deliverable has that id.')
    return { ...row, rights: itemRights(me, row.it.kind, row.it.status) }
  }
  const editNeed = (kind: string) => `${pageLabel(itemPage(kind))}: Edit`

  // ───────────────────────────── reading
  server.registerTool('list_clients', {
    title: 'List clients',
    description: 'The agency’s active clients: slug (use it in the other tools), name, website, and the SEO deliverable types each one gets every month. Also says who you’re signed in as and whether the connector can save or only read.',
    inputSchema: { search: z.string().max(100).optional().describe('Part of a client’s name, to narrow the list') },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ search }) => run(async () => {
    needs('view')
    if (!SEES_WORK.some((p) => can(me, p))) no('Your page access doesn’t include any client work yet. A super admin can change it.')
    const s = search?.trim().toLowerCase()
    const rows = (await db.select({ id: clients.id, slug: clients.slug, name: clients.name, website: clients.website, contentTypes: clients.contentTypes, privateTo: clients.privateTo }).from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name)))
      .filter((c) => seesClient(c, me.id))
    return {
      signed_in_as: personName(me), connector: can(me, 'connector', 'edit') ? 'read and save' : 'read only',
      clients: rows.filter((c) => !s || c.name.toLowerCase().includes(s) || c.slug.includes(s)).map((c) => ({
        slug: c.slug, name: c.name, website: c.website, types: typesFor(c, 'seo').map((t) => ({ type: t.kind, name: t.label, per_month: t.target || null })),
      })),
    }
  }))

  server.registerTool('list_deliverables', {
    title: 'List a client’s deliverables',
    description: 'A client’s SEO deliverables, newest month first: id, type, month, keyword, title, status, whether it has an article yet, live URL and a link to it in the hub. Filter by month, type, stage or a word in the keyword or title.',
    inputSchema: {
      client: z.string().min(1).max(100).describe('The client’s slug or name'),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM. Leave it out for every month'),
      type: z.string().max(60).optional().describe('A type such as blog, service, location or gbp (list_clients shows each client’s types)'),
      stage: z.enum(['to_write', 'in_qa', 'with_client', 'approved', 'live', 'all']).optional()
        .describe('to_write: with the writer (planned, ready to write, writing, or sent back with fixes needed); in_qa; with_client; approved: ready to publish; live: published. Default all'),
      search: z.string().max(100).optional().describe('Part of the keyword or title'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('view')
    const c = await clientBy(a.client)
    const where: SQL[] = [eq(contentItems.clientId, c.id), inArray(contentItems.kind, a.type ? [kindBy(a.type, c, false)] : SEO_KINDS)]
    if (a.month) where.push(eq(contentItems.period, `${a.month}-01`))
    if (a.stage && a.stage !== 'all') where.push(inArray(contentItems.status, STAGES[a.stage]))
    const q = a.search?.trim().replace(/[%_\\]/g, '')
    if (q) where.push(or(ilike(contentItems.keyword, `%${q}%`), ilike(contentItems.title, `%${q}%`), ilike(contentItems.body, `%${q}%`))!)
    const rows = (await db.select({
      id: contentItems.id, kind: contentItems.kind, status: contentItems.status, period: contentItems.period, slot: contentItems.slot, keyword: contentItems.keyword,
      title: contentItems.title, body: contentItems.body, publishDate: contentItems.publishDate, liveUrl: contentItems.liveUrl, indexStatus: contentItems.indexStatus,
      article: sql<boolean>`coalesce(length(${contentItems.content}), 0) > 0`,
    }).from(contentItems).where(and(...where)).orderBy(desc(contentItems.period), asc(contentItems.kind), asc(contentItems.slot), asc(contentItems.keyword)).limit(301))
      .filter((r) => itemRights(me, r.kind, r.status).open)
    return {
      client: c.name, count: Math.min(rows.length, 300), ...(rows.length > 300 ? { more: 'Only the first 300 are listed: narrow it by month, type or stage.' } : {}),
      deliverables: rows.slice(0, 300).map((r) => ({
        id: r.id, type: typeName(c, r.kind), month: month(r.period),
        ...(r.kind === 'gbp' ? { post: `#${r.slot ?? '?'}${r.body ? `: ${r.body.slice(0, 80)}` : ''}` } : { keyword: r.keyword, title: r.title, has_article: r.article }),
        status: statusLabel(r.status, r.kind), publish_date: r.publishDate, live_url: r.liveUrl, ...(r.liveUrl ? { indexing: INDEX_LABEL[r.indexStatus] ?? r.indexStatus } : {}), link: link(r),
      })),
    }
  }))

  server.registerTool('list_queue', {
    title: 'List the writing queue',
    description: 'Every keyword the team approved for writing (Ready to write, from the Plan page), across all clients, oldest approval first: id, client, website, type, month, keyword, search intent (blogs), working title, the team’s notes, who approved it, and whether the team said to write it anyway after a cannibalization flag. Only the ones you may write; has_writing_prompt says whether get_deliverable has a writing prompt for it. Before writing, call get_deliverable and follow writing_prompt. If it is null, say so in a note on the item. Write each with the agency’s skill and save it with save_draft (that sends it to QA1 and takes it out of the queue), or call flag_keyword when it shouldn’t be written.',
    inputSchema: {
      client: z.string().max(100).optional().describe('Only this client (slug or name)'),
      limit: z.number().int().min(1).max(100).optional().describe('How many, default 25'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('view')
    // Ready to write, and not being written by the Claude API writer right now
    const where: SQL[] = [eq(contentItems.status, 'ready'), sql`coalesce(${contentItems.aiStatus}, '') <> 'writing'`, inArray(contentItems.kind, WRITER_KINDS), eq(clients.active, true)]
    const hidden = await hiddenIdsFor(me.id)
    if (hidden.length) where.push(notHidden(contentItems.clientId, hidden)!)
    if (a.client) where.push(eq(contentItems.clientId, (await clientBy(a.client)).id))
    const rows = (await db.select({
      it: { id: contentItems.id, kind: contentItems.kind, status: contentItems.status, period: contentItems.period, keyword: contentItems.keyword, title: contentItems.title,
        intent: contentItems.intent, category: contentItems.category, body: contentItems.body, content: contentItems.content, approvedAt: contentItems.approvedAt, aiForce: contentItems.aiForce, aiNote: contentItems.aiNote },
      client: { id: clients.id, slug: clients.slug, name: clients.name, website: clients.website, contentTypes: clients.contentTypes },
      by: { name: users.name, email: users.email },
    }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).leftJoin(users, eq(users.id, contentItems.approvedBy))
      .where(and(...where)).orderBy(asc(contentItems.approvedAt)).limit(500))
      .filter((r) => !(r.it.content ?? '').trim() && itemRights(me, r.it.kind, r.it.status).edit)
    const n = a.limit ?? 25
    return {
      count: rows.length, ...(rows.length > n ? { showing: n, more: 'Ask again after these are written, or narrow it by client.' } : {}),
      can_save: can(me, 'connector', 'edit'),
      queue: rows.slice(0, n).map(({ it, client, by }) => ({
        id: it.id, client: client.name, client_slug: client.slug, website: client.website, type: typeName(client, it.kind), month: month(it.period),
        keyword: it.keyword, ...(hasIntent(it.kind) ? { intent: intentLabel(it.intent) } : {}), ...(it.title && it.keyword ? { working_title: it.title } : {}),
        ...(it.category ? { category: it.category } : {}), ...(it.body?.trim() ? { team_notes: it.body.trim() } : {}),
        approved_by: personName(by?.email ? { name: by.name, email: by.email } : null) || null, approved_on: it.approvedAt ? isoDay(it.approvedAt) : null,
        ...(it.aiForce ? { write_anyway: `The team wants it written despite a cannibalization flag${it.aiNote ? ` (“${it.aiNote}”)` : ''}: take a different angle, don’t flag it again.` } : {}),
        has_writing_prompt: promptFor(it, client).prompt !== null,
        link: link(it),
      })),
    }
  }))

  server.registerTool('flag_keyword', {
    title: 'Hand a queued keyword back to the team',
    description: 'For a keyword in the writing queue that shouldn’t be written as planned: cannibalization with the client’s existing pages or other deliverables, a keyword that doesn’t fit the client, or something the writing needs that can’t be found. Takes it out of the queue and back to Planned with your reason, which the team sees on the Plan page. Nothing else changes.',
    inputSchema: {
      id,
      reason: z.string().min(3).max(4000).describe('What the problem is, in a few plain sentences, for the team'),
      pages: z.array(z.string().max(500)).max(50).optional().describe('The overlapping pages or deliverables: URLs or keywords'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const { it, client, rights } = await item(a.id)
    if (!rights.edit) no(`Changing a ${typeName(client, it.kind).toLowerCase()} deliverable needs ${editNeed(it.kind)}. A super admin can change your Page access.`)
    if (it.status !== 'ready') no('It isn’t in the writing queue (list_queue shows the ones that are).')
    const note = [a.reason.trim(), ...(a.pages?.length ? [`Overlaps with: ${a.pages.join(', ')}`] : [])].join('\n').slice(0, 4500)
    const ok = (await backToPlan(me, [it.id], via, { note })).length
    if (!ok) no('It just left the queue (someone started writing it), so nothing changed.')
    await logEvent(db, { itemId: it.id, type: 'ai_flagged', byUser: me.id, via: app, note })
    return { flagged: true, next: 'It’s back with the team, with your reason on the Plan tab. They can change the keyword or choose Write anyway, which puts it back in the queue.', link: link(it) }
  }))

  server.registerTool('get_deliverable', {
    title: 'Get a deliverable',
    description: 'One deliverable in full: client, type, keyword, search intent (blogs), title, writing_prompt (the prompt the Content writing page shows for it, filled in; null with writing_prompt_note saying why when it has none), brief (the team’s notes), the H1 and the current article as Markdown (## sections) with its meta title, meta description and URL slug (GBP posts: the post copy), status, QA and client feedback when it was sent back, live URL, and what you can save on it. Before writing, call get_deliverable and follow writing_prompt. If it is null, say so in a note on the item.',
    inputSchema: { id },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('view')
    const { it, client, rights } = await item(a.id)
    const [qa, asks, [images]] = await Promise.all([
      db.select({ stage: qaReviews.stage, passed: qaReviews.passed, comment: qaReviews.comment, at: qaReviews.createdAt }).from(qaReviews).where(eq(qaReviews.itemId, it.id)).orderBy(desc(qaReviews.createdAt)).limit(5),
      db.select({ decision: approvals.decision, comment: approvals.comment, at: approvals.createdAt }).from(approvals).where(eq(approvals.itemId, it.id)).orderBy(desc(approvals.createdAt)).limit(5),
      db.select({ n: sql<number>`count(*)::int` }).from(contentImages).where(eq(contentImages.itemId, it.id)),
    ])
    const gbp = it.kind === 'gbp', saves = can(me, 'connector', 'edit'), writing = SUBMIT_FROM.includes(it.status)
    const wp = promptFor(it, client)
    return {
      id: it.id, client: { name: client.name, slug: client.slug, website: client.website }, type: typeName(client, it.kind), month: month(it.period),
      status: statusLabel(it.status, it.kind), with_the_writer: writing,
      ...(it.status === 'ready' ? { in_writing_queue: true, ...(it.aiForce ? { write_anyway: `The team checked it against the client’s other pages and wants it written anyway${it.aiNote ? ` (flagged before: “${it.aiNote}”)` : ''}: take an angle that doesn’t compete with them, and don’t flag it for cannibalization again.` } : {}) } : {}),
      writing_prompt: wp.prompt, writing_prompt_note: wp.note,
      ...(gbp ? { post_copy: it.body, button: it.cta, post_type: it.category } : {
        keyword: it.keyword, ...(hasIntent(it.kind) ? { intent: intentLabel(it.intent) } : {}), title: it.title, category: it.category, brief: it.body, h1: it.h1,
        article_markdown: it.content && headingsOut(it.content), article_words: words(it.content), meta_title: it.metaTitle, meta_description: it.metaDescription, url_slug: it.urlSlug,
      }),
      linked_page: it.linkedUrl, doc_link: it.docUrl, images_in_hub: images?.n ?? 0, publish_date: it.publishDate,
      live_url: it.liveUrl, ...(it.liveUrl ? { indexing: INDEX_LABEL[it.indexStatus] ?? it.indexStatus } : {}),
      qa_feedback: qa.filter((q) => !q.passed && q.comment).map((q) => ({ step: qaStage(q.stage)?.[1] ?? q.stage, note: q.comment, on: isoDay(q.at) })),
      client_feedback: asks.filter((x) => x.decision !== 'approved' && x.comment).map((x) => ({ note: x.comment, on: isoDay(x.at) })),
      you_can: {
        save_draft: saves && rights.edit && writing,
        save_live_url: saves && !gbp && (rights.publish || rights.edit) && READY.includes(it.status),
        mark_published: saves && !gbp && rights.publish && ['approved', 'scheduled'].includes(it.status),
        record_indexing: saves && (rights.publish || rights.edit) && !!it.liveUrl,
        add_note: saves && rights.comment,
      },
      link: link(it),
    }
  }))

  server.registerTool('get_client_strategy', {
    title: 'Read a client’s strategy',
    description: 'A client’s SEO strategy as the team’s Strategy tab shows it, as Markdown (each section a # heading): the version and where it is (with the writer, in QA, with the client, approved), when it was last updated, its sections and a link to it in the hub. Give section to read one part instead of the whole strategy (a section title, or part of one). Null with a note when the client has no strategy yet. Read only. Before writing for a client, read their strategy and follow it. If a keyword conflicts with it, flag the keyword with the reason.',
    inputSchema: {
      client: z.string().min(1).max(100).describe('The client’s slug or name'),
      section: z.string().max(200).optional().describe('One section’s title, or part of it. Leave it out for the whole strategy'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('view')
    if (!can(me, 'strategy')) no('Reading strategies needs Strategy: View. A super admin can change your Page access.')
    const c = await clientBy(a.client)
    const url = `${hubBase()}/seo/clients/${c.slug}/strategy`
    const { round, step, sections, fromLive } = await teamStrategy(c.id)
    if (!sections.length) return { client: c.name, client_slug: c.slug, strategy_markdown: null, note: `${c.name} has no strategy in the hub yet.`, link: url }
    let picked: (typeof sections)[number][] = sections
    if (a.section?.trim()) {
      const q = a.section.trim().toLowerCase()
      const exact = sections.filter((s) => s.title.trim().toLowerCase() === q)
      picked = exact.length ? exact : sections.filter((s) => s.title.toLowerCase().includes(q))
      if (picked.length !== 1) no(`${picked.length ? `More than one section matches “${a.section}”` : `No section matches “${a.section}”`}. The sections for ${c.name}: ${sections.map((s) => `“${s.title}”`).join(', ')}.`)
    }
    // the live sections carry their own dates; a copy that was sent on is as of when it was sent
    const updated = fromLive ? sections.reduce<Date | null>((m, s) => (s.updatedAt && (!m || s.updatedAt > m) ? s.updatedAt : m), null) : round?.submittedAt ?? round?.updatedAt ?? null
    const where = !round ? 'With the writer (not sent to QA yet)' : round.status === 'approved' ? 'Approved by the client (locked)' : step?.label ?? statusLabel(round.status)
    return {
      client: c.name, client_slug: c.slug, version: round?.round ?? 1, status: where, last_updated: updated?.toISOString() ?? null,
      sections: sections.map((s) => ({ title: s.title, ...(s.clientVisible ? {} : { team_only: true }) })),
      ...(a.section?.trim() ? { section: picked[0].title } : {}),
      strategy_markdown: picked.map((s) => `# ${s.title}\n\n${s.clientVisible ? '' : '_Team only: the client doesn’t see this section._\n\n'}${s.body.trim()}`).join('\n\n'),
      link: url,
    }
  }))

  // ───────────────────────────── saving
  server.registerTool('add_deliverables', {
    title: 'Add deliverables to a month',
    description: 'Adds planned deliverables of one type to a client’s month, one per keyword (GBP posts: one per post idea). For SEO pages, keywords this client already has are skipped. Blogs take each keyword’s search intent, as agreed with the client; other types have none. Needs Content calendar: Edit, or Edit on that kind of deliverable.',
    inputSchema: {
      client: z.string().min(1).max(100).describe('The client’s slug or name'),
      month: z.string().regex(/^\d{4}-\d{2}$/).describe('YYYY-MM'),
      type: z.string().min(1).max(60).describe('One of the client’s types (list_clients), such as blog or service'),
      items: z.array(z.object({
        keyword: z.string().min(1).max(200).describe('The target keyword (GBP posts: the post idea)'),
        title: z.string().max(300).optional().describe('A working title'),
        intent: z.enum(INTENTS.map(([k]) => k) as [string, ...string[]]).optional().describe('Blogs only: the search intent agreed with the client'),
      })).min(1).max(50),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const c = await clientBy(a.client), kind = kindBy(a.type, c, true)
    if (!can(me, 'calendar', 'edit') && !can(me, itemPage(kind), 'edit')) no(`Adding deliverables needs Content calendar: Edit or ${editNeed(kind)}. A super admin can change your Page access.`)
    const period = `${a.month}-01`, gbp = kind === 'gbp'
    if (!hasIntent(kind) && a.items.some((x) => x.intent)) no(`Search intent is only for blogs, not ${typeName(c, kind)}. Leave it out.`)
    const used = new Set(gbp ? [] : (await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, c.id))).map((r) => normKw(r.k)).filter(Boolean))
    let slot = gbp ? ((await db.select({ s: max(contentItems.slot) }).from(contentItems).where(and(eq(contentItems.clientId, c.id), eq(contentItems.kind, 'gbp'), eq(contentItems.period, period))))[0]?.s ?? 0) : 0
    const rows: (typeof contentItems.$inferInsert)[] = [], skipped: string[] = []
    for (const x of a.items) {
      const keyword = x.keyword.trim(), title = x.title?.trim() || null
      if (!keyword) continue
      if (!gbp && used.has(normKw(keyword))) { skipped.push(keyword); continue }
      used.add(normKw(keyword))
      rows.push(gbp ? { clientId: c.id, kind, period, slot: ++slot, body: title ? `${keyword}\n\n${title}` : keyword, createdBy: me.id }
        : { clientId: c.id, kind, period, keyword, title, intent: hasIntent(kind) ? cleanIntent(x.intent ?? '') : null, createdBy: me.id })
    }
    if (!rows.length) no(skipped.length ? `${c.name} already has every one of those keywords.` : 'Nothing to add.')
    const added = await db.transaction(async (tx) => {
      const made = await tx.insert(contentItems).values(rows).returning({ id: contentItems.id, kind: contentItems.kind, keyword: contentItems.keyword, title: contentItems.title, slot: contentItems.slot })
      await logEvents(tx, made.map((r) => ({ itemId: r.id, type: 'created', byUser: me.id, via: app })))
      return made
    })
    return {
      added: added.map((r) => ({ id: r.id, ...(gbp ? { post: `#${r.slot}` } : { keyword: r.keyword, title: r.title }), link: link(r) })),
      ...(skipped.length ? { skipped_already_used: skipped } : {}),
    }
  }))

  server.registerTool('save_draft', {
    title: 'Save a draft',
    description: 'Saves writing on a deliverable while it’s with the writer (planned, ready to write, writing, or sent back by QA or the client): the H1 headline, the article as Markdown, meta title, meta description, URL slug, title, keyword, category; for GBP posts the post copy and button. Fields left out stay as they are. A # heading at the top of the article becomes the H1 when it has none yet (send h1 to change one it has). Images in the Markdown are left out. Replacing an article that’s already there needs replace_article. When a first draft has the article, H1, meta title, meta description and slug (GBP: the post copy), the hub adds photos from the client’s library whose tags match it and sends it to QA1, or leaves it at Writing for the person to add one when none match; send_to_qa: false keeps it with the writer. Work QA or the client sent back stays for the person to send on.',
    inputSchema: {
      id,
      h1: z.string().max(300).optional().describe('The H1: the headline at the top of the page'),
      article_markdown: z.string().max(400_000).optional().describe('The whole article in ordinary Markdown: ## for sections (H2), ### for sub-sections, paragraphs, lists, links, bold, tables. The headline goes in h1 (a # heading at the top is used as the H1 when there isn’t one yet)'),
      replace_article: z.boolean().optional().describe('true to replace an article it already has (check with the person first)'),
      meta_title: z.string().max(300).optional(),
      meta_description: z.string().max(1000).optional(),
      url_slug: z.string().max(200).optional().describe('Lowercase words joined by hyphens'),
      title: z.string().max(300).optional(),
      keyword: z.string().max(200).optional(),
      category: z.string().max(120).optional(),
      post_copy: z.string().max(5000).optional().describe('GBP posts only: the post text'),
      button: z.string().max(120).optional().describe('GBP posts only: the button'),
      send_to_qa: z.boolean().optional().describe('Leave it out to send a finished first draft to QA1 with photos from the library; false keeps it with the writer'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const { it, client, rights } = await item(a.id)
    if (!rights.edit) no(`Changing a ${typeName(client, it.kind).toLowerCase()} deliverable needs ${editNeed(it.kind)}. A super admin can change your Page access.`)
    if (!SUBMIT_FROM.includes(it.status)) no(`It’s at ${statusLabel(it.status, it.kind)} now, so it can only be changed in the hub (QA can send it back to the writer).`)
    if (!client.active) no(`${client.name} is paused or lost, so nothing is written for them until a super admin sets them back to Active.`)
    const gbp = it.kind === 'gbp'
    if (gbp && [a.article_markdown, a.h1, a.meta_title, a.meta_description, a.url_slug, a.title, a.keyword].some((v) => v !== undefined)) no('GBP posts have post_copy, button and category, not an article.')
    if (!gbp && (a.post_copy !== undefined || a.button !== undefined)) no('post_copy and button are only for GBP posts.')
    const f: Partial<typeof contentItems.$inferInsert> = {}
    const text = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null)
    let left: { images: number; title: string | null } = { images: 0, title: null }
    if (a.article_markdown !== undefined) {
      const scope = { clientId: it.clientId, itemId: it.id }, hub = toHub(a.article_markdown, scope)
      const next = hub.md.trim() ? storedArticle(sanitizeDoc(markdownToDoc(hub.md), scope)) : { content: null, contentJson: null }
      if ((it.content ?? '').trim() && (next.content ?? '') !== it.content && !a.replace_article) no(`It already has an article (${words(it.content)} words). Check with the person, then send replace_article: true to replace it.`)
      Object.assign(f, next)
      left = hub
    }
    // an H1 sent as h1 is saved like any field; one taken from the article only fills an empty H1, so resending an article
    // can't undo an H1 changed in the hub
    if (a.h1 !== undefined) f.h1 = text(a.h1)
    else if (left.title && !it.h1) f.h1 = left.title
    const aboutTitle = !left.title ? null
      : a.h1 !== undefined ? { title_heading_left_out: 'The # heading at the top was left out of the article: the H1 is the one you sent.' }
      : !it.h1 ? { h1_from_article: `The # heading at the top was saved as the H1: “${left.title}”.` }
      : it.h1 === left.title ? { title_heading_left_out: 'The # heading at the top is the H1, so it was left out of the article.' }
      : { title_heading_left_out: `The # heading at the top was left out of the article. The H1 stays “${it.h1}”: send h1 to change it.` }
    if (a.meta_title !== undefined) f.metaTitle = text(a.meta_title)
    if (a.meta_description !== undefined) f.metaDescription = text(a.meta_description)
    if (a.url_slug !== undefined) f.urlSlug = a.url_slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || null
    if (a.title !== undefined) f.title = text(a.title)
    if (a.keyword !== undefined) f.keyword = text(a.keyword)
    if (a.category !== undefined) f.category = text(a.category)
    if (a.post_copy !== undefined) f.body = text(a.post_copy)
    if (a.button !== undefined) f.cta = text(a.button)
    if (!gbp && !(f.keyword !== undefined ? f.keyword : it.keyword) && !(f.title !== undefined ? f.title : it.title)) no('It needs a keyword or a title.')
    if (it.status === 'planned' && hasIntent(it.kind) && !it.intent) no('This blog has no search intent yet, and a blog can’t leave planning without one. Ask the team to choose it in the hub (the Plan page), then save again.')
    const fields = changedFields(it.kind, it, f)
    if (!fields.length) return { saved: [], note: 'Nothing changed.', link: link(it) }
    const [ok] = await db.update(contentItems).set({ ...f, updatedAt: new Date() }).where(and(eq(contentItems.id, it.id), inArray(contentItems.status, SUBMIT_FROM))).returning({ id: contentItems.id })
    if (!ok) no('It just moved on from the writer, so nothing was saved. Check it in the hub.')
    await logEvent(db, { itemId: it.id, type: 'edited', byUser: me.id, via: app, fields })
    // the first article (or GBP post copy) moves it to Writing, which takes it out of the writing queue
    let status = await startWriting(me, it.id, via)

    // a finished first draft: photos from the client's library chosen by their tags (only when it has none yet), then on
    // to QA1 as the person, logged as done through the app (src/lib/firstDraft.ts). Work QA or the client sent back stays
    // for the person to send.
    let f2: Finished = { status, picked: [], had: 0, sent: null, sentTo: null, notSent: null }
    if (status === 'drafting' && a.send_to_qa !== false) {
      f2 = await finishFirstDraft(me, it.id, via, app)
      if (f2.sent) aiCheckSoon(f2.sent)
      status = f2.status
    }
    const { picked, had, sentTo, notSent } = f2
    return {
      saved: fields, status: statusLabel(status, it.kind),
      ...(picked.length ? { images_added: picked.map((x) => ({ photo: x.name, matched_tags: x.tags, alt_text: x.alt ?? 'none yet: QA should add it' })) } : had ? { images: `It already had ${had} photo${had > 1 ? 's' : ''}, so none were added.` } : {}),
      ...(left.images ? { images_left_out: left.images, about_images: 'Images in the Markdown were left out: photos only come from the client’s library, chosen by their tags.' } : {}),
      ...aboutTitle,
      ...(sentTo ? { sent_to: sentTo, next: `It’s with ${sentTo} now. The AI check runs on it, and QA can send it back to the writer with notes.` }
        : { next: notSent ?? (['qa_failed', 'changes_requested'].includes(status) ? 'It was sent back, so the person checks your changes and sends it on in the hub.' : 'It stays with the writer: the person checks it, adds a photo and sends it to QA.') }),
      link: link(it),
    }
  }))

  server.registerTool('save_live_url', {
    title: 'Save the live URL',
    description: 'Saves the address a deliverable went live at, once it’s approved. When it’s approved or scheduled and you have Publishing: Edit, that also marks it published (send mark_published: false to only save the address). Not for GBP posts.',
    inputSchema: {
      id,
      live_url: z.string().min(4).max(2000).describe('The full address, starting with https://'),
      mark_published: z.boolean().optional().describe('Leave it out to mark it published when it can be; false only saves the address'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const { it, client, rights } = await item(a.id)
    if (it.kind === 'gbp') no('GBP posts get their link in the hub.')
    if (!rights.publish && !rights.edit) no(`Saving the live URL needs Publishing: Edit or ${editNeed(it.kind)}.`)
    if (!READY.includes(it.status)) no(`The live URL goes on once it’s approved. It’s at ${statusLabel(it.status, it.kind)} now.`)
    const due = a.mark_published !== false && ['approved', 'scheduled'].includes(it.status)
    if (a.mark_published && due && !rights.publish) no('Marking it published needs Publishing: Edit. Nothing was saved.')
    const publish = due && rights.publish
    const url = cleanUrl(a.live_url)
    if (!url || /\s/.test(url) || !URL.canParse(url)) no('Give the page’s full web address, starting with https://.')
    let warning: string | undefined
    const site = client.website ? cleanUrl(client.website) : null
    if (site && URL.canParse(site)) {
      const bare = (u: string) => new URL(u).hostname.replace(/^www\./, '')
      const h = bare(url), s = bare(site)
      if (h !== s && !h.endsWith(`.${s}`)) warning = `This address isn’t on ${s}. Check it’s the right page.`
    }
    if (url !== it.liveUrl) {
      await db.update(contentItems).set({ liveUrl: url, updatedAt: new Date() }).where(eq(contentItems.id, it.id))
      await logEvent(db, { itemId: it.id, type: 'live_url', byUser: me.id, via: app, note: url })
    }
    let status = it.status
    if (publish) { await moveItem(me, it.id, 'published', via); status = 'published' }
    return { live_url: url, changed: url !== it.liveUrl, status: statusLabel(status, it.kind), ...(due && !publish ? { note: 'Saved. Someone with Publishing: Edit marks it published.' } : {}), ...(warning ? { warning } : {}), link: link(it) }
  }))

  server.registerTool('record_indexing', {
    title: 'Record indexing',
    description: 'Records whether Google has indexed a live deliverable’s page, after you’ve checked (for example with a site: search or Search Console), with an optional note on what you found.',
    inputSchema: {
      id,
      status: z.enum(['indexed', 'not_indexed', 'pending', 'quota_exceeded', 'unknown']),
      note: z.string().max(500).optional().describe('What you checked and found'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const { it, rights } = await item(a.id)
    if (!rights.publish && !rights.edit) no(`Recording indexing needs Publishing: Edit or ${editNeed(it.kind)}.`)
    if (!it.liveUrl) no('It has no live URL yet, so there’s nothing to check.')
    const changed = a.status !== it.indexStatus, note = a.note?.trim()
    if (changed) await db.update(contentItems).set({ indexStatus: a.status, updatedAt: new Date() }).where(eq(contentItems.id, it.id))
    await logEvents(db, [
      ...(changed ? [{ itemId: it.id, type: 'edited', byUser: me.id, via: app, fields: [fieldLabel(it.kind, 'indexStatus')], note: a.status }] : []),
      ...(note ? [{ itemId: it.id, type: 'note', byUser: me.id, via: app, note }] : []),
    ])
    return { indexing: INDEX_LABEL[a.status], changed, link: link(it) }
  }))

  server.registerTool('add_note', {
    title: 'Add a note',
    description: 'Adds a note to a deliverable’s History, for the team only (the client never sees it): what you did, what’s left, anything QA should know.',
    inputSchema: { id, note: z.string().min(1).max(2000) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    needs('edit')
    const { it, rights } = await item(a.id)
    if (!rights.comment) no('Adding notes needs Edit on this kind of deliverable, or QA, Client approvals or Publishing access.')
    const note = a.note.trim()
    if (!note) no('Write the note first.')
    await logEvent(db, { itemId: it.id, type: 'note', byUser: me.id, via: app, note })
    return { added: true, link: link(it) }
  }))

  // ───────────────────────────── the image library (the Images tab's rules: Image library or Marketing Hub, View to read, Edit to change)
  function library(level: 'view' | 'edit') {
    needs(level)
    if (!can(me, 'images', level) && !can(me, 'marketing', level)) {
      no(level === 'edit' ? 'Changing a client’s image library needs Image library: Edit. A super admin can change it in Page access.' : 'Reading a client’s image library needs Image library: View. A super admin can change it in Page access.')
    }
  }
  const imageId = z.string().max(64).describe('The image’s id, from list_client_images')
  const tagList = z.array(z.string().min(1).max(60)).max(20)
  // one tag name per tag, as typed (case ignored when matching)
  const tagNames = (list: string[] | undefined) => {
    const seen = new Map<string, string>()
    for (const t of list ?? []) { const n = t.replace(/\s+/g, ' ').trim().slice(0, 60); if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n) }
    return [...seen.values()]
  }
  const clip = (v: string | undefined, n: number) => (v === undefined ? undefined : v.replace(/\s+/g, ' ').trim().slice(0, n) || null)
  // a library photo this person can reach: not deleted, and its client is active
  async function photo(pid: string) {
    if (!z.uuid().safeParse(pid).success) no('That isn’t an image id. list_client_images gives each one’s id.')
    const [row] = await db.select({ img: libraryImages, client: { id: clients.id, slug: clients.slug, name: clients.name } })
      .from(libraryImages).innerJoin(clients, eq(clients.id, libraryImages.clientId))
      .where(and(eq(libraryImages.id, pid), isNull(libraryImages.archivedAt), eq(clients.active, true))).limit(1)
    if (!row) no('No image has that id.')
    return row
  }
  async function addTags(clientId: string, ids: string[], names: string[]) {
    for (const n of names) {
      const tagId = await libraryTagId(db, clientId, n)
      await db.insert(libraryImageTags).values(ids.map((i) => ({ imageId: i, tagId }))).onConflictDoNothing()
    }
  }
  async function removeTags(clientId: string, ids: string[], names: string[]) {
    if (!names.length) return
    const tags = await db.select({ id: imageTags.id }).from(imageTags).where(and(eq(imageTags.clientId, clientId), inArray(sql`lower(${imageTags.name})`, names.map((n) => n.toLowerCase()))))
    if (tags.length) await db.delete(libraryImageTags).where(and(inArray(libraryImageTags.imageId, ids), inArray(libraryImageTags.tagId, tags.map((t) => t.id))))
  }
  // the photos as the tools give them
  async function photosOut(rows: (typeof libraryImages.$inferSelect)[]) {
    const ids = rows.map((r) => r.id)
    const tags = ids.length ? await db.select({ imageId: libraryImageTags.imageId, name: imageTags.name }).from(libraryImageTags).innerJoin(imageTags, eq(imageTags.id, libraryImageTags.tagId)).where(inArray(libraryImageTags.imageId, ids)).orderBy(asc(imageTags.sort), asc(imageTags.name)) : []
    const uses = ids.length ? await db.select({ imageId: contentImages.imageId, n: sql<number>`count(*)::int` }).from(contentImages).where(inArray(contentImages.imageId, ids)).groupBy(contentImages.imageId) : []
    const byIds = [...new Set(rows.map((r) => r.uploadedBy).filter((v): v is string => !!v))]
    const people = byIds.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, byIds)) : []
    return rows.map((r) => ({
      id: r.id, file_name: r.originalName, url: `${hubBase()}${libraryUrl(r.clientId, r.fileName)}`, preview_url: `${hubBase()}${libraryUrl(r.clientId, r.previewName)}`,
      alt_text: r.altText, description: r.description, tags: tags.filter((t) => t.imageId === r.id).map((t) => t.name),
      width: r.width, height: r.height, size_bytes: r.sizeBytes, added_on: isoDay(r.createdAt),
      added_by: r.fromClient ? 'the client' : personName(people.find((p) => p.id === r.uploadedBy)) || null,
      used_on_deliverables: uses.find((u) => u.imageId === r.id)?.n ?? 0,
    }))
  }
  const photoById = async (pid: string) => (await photosOut(await db.select().from(libraryImages).where(eq(libraryImages.id, pid))))[0]

  server.registerTool('list_client_images', {
    title: 'List a client’s images',
    description: 'The photos in a client’s image library (the Images tab), newest first: id, file name, address, alt text, description, tags, size, when and by whom it was added, and how many deliverables use it. The addresses open only for people signed in to the hub. Search looks in the file name, alt text, description and tags; tag gives only photos with that tag. Also gives the client’s tags with how many photos have each.',
    inputSchema: {
      client: z.string().max(100).describe('The client’s slug or name'),
      search: z.string().max(100).optional().describe('Words to look for in the file name, alt text, description or tags'),
      tag: z.string().max(60).optional().describe('Only photos with this tag'),
      limit: z.number().int().min(1).max(200).optional().describe('How many to give (default 50, at most 200)'),
      offset: z.number().int().min(0).optional().describe('How many to skip, for the next page'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    library('view')
    const c = await clientBy(a.client), limit = a.limit ?? 50, offset = a.offset ?? 0
    const where: SQL[] = [eq(libraryImages.clientId, c.id), isNull(libraryImages.archivedAt)]
    const tagged = (cond: SQL) => sql`exists (select 1 from ${libraryImageTags} join ${imageTags} on ${imageTags.id} = ${libraryImageTags.tagId} where ${libraryImageTags.imageId} = ${libraryImages.id} and ${cond})`
    if (a.tag?.trim()) where.push(tagged(sql`lower(${imageTags.name}) = lower(${a.tag.trim()})`))
    for (const w of (a.search ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
      const like = `%${w.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
      where.push(or(ilike(libraryImages.originalName, like), ilike(libraryImages.altText, like), ilike(libraryImages.description, like), tagged(ilike(imageTags.name, like)))!)
    }
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(libraryImages).where(and(...where))
    const rows = await db.select().from(libraryImages).where(and(...where)).orderBy(desc(libraryImages.createdAt), asc(libraryImages.id)).limit(limit).offset(offset)
    const tags = await db.select({ name: imageTags.name, photos: sql<number>`count(${libraryImages.id})::int` }).from(imageTags)
      .leftJoin(libraryImageTags, eq(libraryImageTags.tagId, imageTags.id)).leftJoin(libraryImages, and(eq(libraryImages.id, libraryImageTags.imageId), isNull(libraryImages.archivedAt)))
      .where(eq(imageTags.clientId, c.id)).groupBy(imageTags.id, imageTags.name, imageTags.sort).orderBy(asc(imageTags.sort), asc(imageTags.name))
    return { client: c.slug, total, offset, more: offset + rows.length < total, images: await photosOut(rows), tags }
  }))

  server.registerTool('add_client_images', {
    title: 'Add images to a client’s library',
    description: 'Downloads 1 to 20 images from links the person gave you and saves the hub’s own copy in the client’s image library, with an optional file name, alt text, description and tags. Takes direct https image links, Google Drive file links and Dropbox file links (shared with anyone who has the link); not folder links, Google Docs or web pages. JPEG, PNG, WebP, GIF and AVIF only, up to 25 MB each. A photo already in the client’s library (the exact same file) is skipped. Each link gets its own result: added (with the new image’s id), skipped or failed, with the reason; one failure doesn’t stop the others. Only use links the person gave you or asked you to use.',
    inputSchema: {
      client: z.string().max(100).describe('The client’s slug or name'),
      items: z.array(z.object({
        url: z.string().min(1).max(2000).describe('An https link to one image file'),
        file_name: z.string().max(200).optional().describe('The name to show in the library (otherwise the file’s own name)'),
        alt_text: z.string().max(250).optional(),
        description: z.string().max(1000).optional().describe('A short note on what the photo shows, for the team'),
        tags: tagList.optional().describe('Tags to put on it, such as the service or place it shows; new ones are created'),
      })).min(1).max(20),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, (a) => run(async () => {
    library('edit')
    const c = await clientBy(a.client)
    const results: { item: number; url: string; result: 'added' | 'skipped' | 'failed'; reason?: string; id?: string; file_name?: string }[] = []
    for (const [i, it] of a.items.entries()) {
      const base = { item: i + 1, url: it.url }
      try {
        const link = directUrl(it.url)
        if ('error' in link) { results.push({ ...base, result: 'failed', reason: link.error }); continue }
        const got = await download(link.url, opts.download)
        const problem = imageProblem(got.bytes, got.contentType)
        if (problem) { results.push({ ...base, result: 'failed', reason: problem }); continue }
        const hash = sha256(got.bytes)
        const [dup] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, c.id), eq(libraryImages.contentSha256, hash), isNull(libraryImages.archivedAt))).limit(1)
        if (dup) { results.push({ ...base, result: 'skipped', reason: 'This exact file is already in the client’s library.', id: dup.id }); continue }
        const name = cleanFileName(it.file_name?.trim() || got.fileName)
        const saved = await saveLibraryFile(db, c.id, got.bytes, { uploadedBy: me.id, originalName: name })
        const [img] = await db.insert(libraryImages).values({ clientId: c.id, ...saved, originalName: name, altText: clip(it.alt_text, 250), description: clip(it.description, 1000), uploadedBy: me.id })
          .returning({ id: libraryImages.id })
        await addTags(c.id, [img.id], tagNames(it.tags))
        results.push({ ...base, result: 'added', id: img.id, file_name: name })
      } catch (e) {
        if (e instanceof LinkError || e instanceof ImageError) { results.push({ ...base, result: 'failed', reason: e.message }); continue }
        console.error('[connector] an image link failed', e instanceof Error ? e.message : e)
        results.push({ ...base, result: 'failed', reason: 'The hub couldn’t save it. Try again; if it keeps failing, add it on the Images tab.' })
      }
    }
    const count = (r: string) => results.filter((x) => x.result === r).length
    return { client: c.slug, added: count('added'), skipped: count('skipped'), failed: count('failed'), results }
  }))

  server.registerTool('update_client_image', {
    title: 'Change an image’s details',
    description: 'Changes one library image’s file name, alt text, description or tags. Leave out what shouldn’t change; an empty alt text or description clears it. tags replaces all of its tags; add_tags and remove_tags change only those.',
    inputSchema: {
      id: imageId,
      file_name: z.string().max(200).optional(),
      alt_text: z.string().max(250).optional(),
      description: z.string().max(1000).optional(),
      tags: tagList.optional().describe('All of its tags (the ones not listed come off)'),
      add_tags: tagList.optional(),
      remove_tags: tagList.optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    library('edit')
    const { img, client } = await photo(a.id)
    if ([a.file_name, a.alt_text, a.description, a.tags, a.add_tags, a.remove_tags].every((v) => v === undefined)) no('Say what to change: file_name, alt_text, description or tags.')
    const set: Partial<typeof libraryImages.$inferInsert> = {}
    if (a.file_name !== undefined) set.originalName = cleanFileName(a.file_name)
    if (a.alt_text !== undefined) set.altText = clip(a.alt_text, 250)
    if (a.description !== undefined) set.description = clip(a.description, 1000)
    if (Object.keys(set).length) await db.update(libraryImages).set(set).where(eq(libraryImages.id, img.id))
    if (a.tags !== undefined) {
      await db.delete(libraryImageTags).where(eq(libraryImageTags.imageId, img.id))
      await addTags(client.id, [img.id], tagNames(a.tags))
    }
    await addTags(client.id, [img.id], tagNames(a.add_tags))
    await removeTags(client.id, [img.id], tagNames(a.remove_tags))
    return { updated: true, client: client.slug, image: await photoById(img.id) }
  }))

  server.registerTool('tag_client_images', {
    title: 'Tag images',
    description: 'Adds tags to, or takes tags off, up to 100 images of one client at once (the hub picks photos for drafts by their tags). New tags are created; other tags stay as they are.',
    inputSchema: {
      ids: z.array(imageId).min(1).max(100).describe('The images’ ids, all from the same client'),
      add: tagList.optional().describe('Tags to put on every one'),
      remove: tagList.optional().describe('Tags to take off every one'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    library('edit')
    const add = tagNames(a.add), remove = tagNames(a.remove)
    if (!add.length && !remove.length) no('Say which tags to add or remove.')
    const ids = [...new Set(a.ids)], found: Awaited<ReturnType<typeof photo>>[] = []
    for (const i of ids) found.push(await photo(i))
    const clientIds = new Set(found.map((f) => f.client.id))
    if (clientIds.size > 1) no('Those images belong to more than one client. Tag one client’s images at a time.')
    const clientId = found[0].client.id
    await addTags(clientId, ids, add)
    await removeTags(clientId, ids, remove)
    return { client: found[0].client.slug, images: ids.length, added: add, removed: remove }
  }))

  server.registerTool('delete_client_image', {
    title: 'Delete an image',
    description: 'Deletes one image from a client’s library, as the Images tab’s Delete does: it comes off every deliverable that uses it and no longer shows anywhere in the hub. Before calling this, tell the person which image it is (its file name and the deliverables that use it) and ask them to confirm; only call it once they say yes.',
    inputSchema: { id: imageId },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    library('edit')
    const { img, client } = await photo(a.id)
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(contentImages).where(eq(contentImages.imageId, img.id))
    await archiveLibraryImage(img.id)
    return { deleted: true, client: client.slug, id: img.id, file_name: img.originalName, removed_from_deliverables: n }
  }))

  return server
}
