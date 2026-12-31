'use server'
// Deliverables, QA, planning, publishing dates, tasks and strategy, for both the SEO and Marketing hubs.
// Each action checks who is signed in first, and what their page access lets them do (src/lib/access.ts): deliverables
// by itemRights, status changes in src/lib/workflow.ts, planning by Monthly plan, dates by Publishing, strategy by Strategy.
import { redirect } from 'next/navigation'
import { withFlash } from '@/lib/flash'
import { revalidatePath } from 'next/cache'
import { and, asc, eq, inArray, isNull, max, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { clients, contentItems, comments, tasks, strategySections, strategyRevisions, strategyComments, strategyBriefs, libraryImages, libraryImageTags } from '@/db/schema'
import { requireAgency, requireSuperAdmin, requireAccess, can, homeFor, itemRights, itemPage, hubPage } from '@/lib/perm'
import { cleanUrl, isMkt } from '@/lib/format'
import { qaHome, HUB_BASE, HUB_KINDS, KIND_PATH, PLAN_OPEN, cleanIntent, hasIntent, hubOf, itemHref, normKw, parsePlanLines, personName, spreadDays, toPeriod, typesFor, type Hub } from '@/lib/seo'
import { AiError, aiCheck, makeBrief } from '@/lib/aiReview'
import { sanitizeDoc, storedArticle, type ImageScope } from '@/lib/article'
import { WorkflowError, aiCheckSoon, flows, moveItem, startWriting, submitItem, reviewItem, marketingReview, clientDecision, undoLast, writersOf } from '@/lib/workflow'
import { flowChoices, flowOf, ownsStep, stepOf } from '@/lib/flow'
import { changedFields, logEvent, logEvents } from '@/lib/events'
import { strategyLocked } from '@/lib/docflow'
import { attachLibraryImages } from '@/lib/imageMatch'
import { ImageError, cleanFileName, libraryTagId, saveLibraryFile, sha256 } from '@/lib/library'
import { LinkError, downloadImage, imageProblem } from '@/lib/remoteImage'
import { scanPage, sitePage } from '@/lib/siteImages'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const done = (path: string, msg: string) => go(path, 'ok', msg)
const fail = (path: string, msg: string) => go(path, 'err', msg)
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const orNull = (v: string) => (v === '' ? null : v)
const isId = (v: string) => z.uuid().safeParse(v).success
// an item's page, in the hub its type belongs to
const itemPath = async (id: string) => { const it = await db.query.contentItems.findFirst({ where: eq(contentItems.id, id), columns: { kind: true } }); return it ? itemHref({ id, kind: it.kind }) : '/seo' }

type Rights = ReturnType<typeof itemRights>
// the deliverable, if the signed-in person's page access lets them do this to it; otherwise back with a message
async function guard(id: string, need: (r: Rights) => boolean) {
  const me = await requireAgency()
  const it = isId(id) ? await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) }) : undefined
  if (!it) return fail('/seo', 'That deliverable no longer exists.')
  const r = itemRights(me, it.kind, it.status)
  if (!need(r)) return fail(r.open ? itemHref(it) : homeFor(me), 'You don’t have access to do that. A super admin can change it.')
  return { me, it, r }
}

// run a workflow step; a rule it breaks comes back as a message on the page
async function step<T>(back: string, fn: () => Promise<T>): Promise<T> {
  try { return await fn() } catch (e) { if (e instanceof WorkflowError) return fail(back, e.message); throw e }
}

// ───────────────────────────── adding and editing deliverables
class FieldError extends Error {}

// the article from the editor (sent only when it changed): cleaned, then stored with its Markdown copy.
// undefined = leave the article as it is.
function readArticle(fd: FormData, scope: ImageScope) {
  const raw = fd.get('contentJson')
  if (typeof raw !== 'string' || !raw) return undefined
  if (raw.length > 5_000_000) throw new FieldError('The article is too long to save. Split it, or take out pasted formatting.')
  let json: unknown
  try { json = JSON.parse(raw) } catch { throw new FieldError('The article didn’t come through. Reload the page and try again (copy your text first).') }
  return storedArticle(sanitizeDoc(json, scope))
}

function readFields(fd: FormData, kind: string, scope: ImageScope) {
  const live = str(fd, 'liveUrl')
  const o = {
    keyword: orNull(str(fd, 'keyword')), title: orNull(str(fd, 'title')), category: orNull(str(fd, 'category')), period: toPeriod(str(fd, 'period')),
    body: orNull(str(fd, 'body')), cta: orNull(str(fd, 'cta')),
    slot: str(fd, 'slot') ? Math.max(1, Math.min(9, parseInt(str(fd, 'slot')) || 1)) : null,
    linkedUrl: cleanUrl(str(fd, 'linkedUrl')), liveUrl: live.includes('\n') ? live : cleanUrl(live),
    refreshStatus: orNull(str(fd, 'refreshStatus')),
    indexStatus: ['unknown', 'pending', 'indexed', 'not_indexed', 'quota_exceeded'].includes(str(fd, 'indexStatus')) ? str(fd, 'indexStatus') : 'unknown',
    content: fd.has('content') ? String(fd.get('content') ?? '').replace(/\s+$/, '') || null : undefined as string | null | undefined,
    contentJson: fd.has('content') ? null : undefined, // a plain-text script (videos) has no editor copy
    h1: fd.has('h1') ? orNull(str(fd, 'h1')) : undefined,
    intent: hasIntent(kind) && fd.has('intent') ? cleanIntent(str(fd, 'intent')) : undefined, // blogs only
    metaTitle: fd.has('metaTitle') ? orNull(str(fd, 'metaTitle')) : undefined,
    metaDescription: fd.has('metaDescription') ? orNull(str(fd, 'metaDescription')) : undefined,
    docUrl: fd.has('docUrl') ? cleanUrl(str(fd, 'docUrl')) : undefined,
    urlSlug: fd.has('urlSlug') ? orNull(str(fd, 'urlSlug').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')) : undefined,
  }
  if (kind === 'gbp') { o.keyword = null; o.title = null }
  const article = readArticle(fd, scope)
  return article ? { ...o, ...article } : o
}

export async function createItem(clientId: string, kind: string, fd: FormData) {
  const me = await requireAccess(itemPage(kind))
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) })
  if (!c || !KIND_PATH[kind]) return fail('/seo', 'That client or type doesn’t exist.')
  const back = `${HUB_BASE[hubOf(kind)]}/clients/${c.slug}/${KIND_PATH[kind]}`
  let f: ReturnType<typeof readFields>
  try { f = readFields(fd, kind, { clientId }) } catch (e) { if (e instanceof FieldError) return fail(`${back}/new`, e.message); throw e }
  if (kind !== 'gbp' && !f.keyword && !f.title) return fail(`${back}/new`, isMkt(kind) ? 'Give it a name.' : 'Give it a keyword or a title.')
  // a page can start on Content refresh instead of Content creation; otherwise its type's workflow (set by the database)
  const wf = flowChoices(await flows(), kind).find((x) => x.key === str(fd, 'workflow'))
  const [it] = await db.insert(contentItems).values({ ...f, clientId, kind, createdBy: me.id, ...(wf ? { workflowId: wf.id, workflowVersion: wf.version } : {}) }).returning({ id: contentItems.id })
  await logEvent(db, { itemId: it.id, type: 'created', byUser: me.id, note: wf && wf.key !== 'content' ? wf.name : null })
  return done(itemHref({ id: it.id, kind }), 'Added')
}

export async function updateItem(id: string, fd: FormData) {
  const { me, it } = await guard(id, (r) => r.edit)
  let f: ReturnType<typeof readFields>
  try { f = readFields(fd, it.kind, { clientId: it.clientId, itemId: it.id }) } catch (e) { if (e instanceof FieldError) return fail(`${itemHref(it)}?tab=edit`, e.message); throw e }
  // Content creation ↔ Content refresh, only before it reaches QA (it then starts on that workflow's live version)
  const all = await flows(), wf = PLAN_OPEN.includes(it.status) ? flowChoices(all, it.kind).find((x) => x.key === str(fd, 'workflow') && x.id !== it.workflowId) : undefined
  const fields = changedFields(it.kind, it, f)
  await db.update(contentItems).set({ ...f, ...(wf ? { workflowId: wf.id, workflowVersion: wf.version } : {}), updatedAt: new Date() }).where(eq(contentItems.id, id))
  await logEvents(db, [
    ...(fields.length ? [{ itemId: id, type: 'edited', byUser: me.id, fields }] : []),
    ...(wf ? [{ itemId: id, type: 'workflow', byUser: me.id, note: wf.name }] : []),
  ])
  // the first article (or GBP post copy) saved moves an SEO deliverable from Planned or Ready to write to Writing
  if (!isMkt(it.kind) && (it.status === 'planned' || it.status === 'ready')) {
    const now = await startWriting(me, id, 'team')
    if (now === 'drafting') return done(itemHref(it), 'Saved. It’s at Writing now.')
    if (hasIntent(it.kind) && !(f.intent ?? it.intent) && (f.content ?? '').trim()) return done(itemHref(it), 'Saved. Choose its search intent so it can move to Writing.')
  }
  return done(itemHref(it), fields.length || wf ? 'Saved' : 'No changes to save')
}

export async function deleteItem(id: string) {
  await guard(id, (r) => r.edit)
  const [it] = await db.select({ kind: contentItems.kind, slug: clients.slug, status: contentItems.status }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).where(eq(contentItems.id, id))
  if (!it) return fail('/seo', 'That deliverable no longer exists.')
  if (!PLAN_OPEN.includes(it.status)) return fail(itemHref({ id, kind: it.kind }), 'Only deliverables that haven’t reached QA can be deleted.')
  await db.delete(contentItems).where(eq(contentItems.id, id))
  return done(`${HUB_BASE[hubOf(it.kind)]}/clients/${it.slug}/${KIND_PATH[it.kind]}`, 'Deleted')
}

export async function addComment(id: string, fd: FormData) {
  const { me } = await guard(id, (r) => r.comment)
  const body = str(fd, 'body').slice(0, 5000)
  const it = await db.query.contentItems.findFirst({ where: eq(contentItems.id, id), columns: { clientId: true, kind: true } })
  if (!it) return fail('/seo', 'That deliverable no longer exists.')
  if (!body) return fail(itemHref({ id, kind: it.kind }), 'Write a comment first.')
  await db.insert(comments).values({ itemId: id, clientId: it.clientId, userId: me.id, author: personName(me), body, internal: fd.get('internal') === 'on' })
  return done(itemHref({ id, kind: it.kind }), fd.get('internal') === 'on' ? 'Comment added (team only)' : 'Comment added: the client can see it')
}

// a note in the deliverable's History (team only, never shown to the client)
export async function addNote(id: string, fd: FormData) {
  const { me, it } = await guard(id, (r) => r.comment)
  const body = str(fd, 'note').slice(0, 2000)
  if (!body) return fail(`${itemHref(it)}#history`, 'Write a note first.')
  await logEvent(db, { itemId: id, type: 'note', byUser: me.id, note: body })
  return done(`${itemHref(it)}#history`, 'Note added')
}

// the AI compares the deliverable with the client's strategy and leaves team-only notes
export async function aiCheckAction(id: string) {
  const { me } = await guard(id, (r) => r.edit || r.signoff)
  const back = await itemPath(id)
  let verdict: string
  try { verdict = (await aiCheck(db, id, me.id)).verdict }
  catch (e) { console.error('AI check failed', e); return fail(back, e instanceof AiError ? e.message : 'The AI check didn’t work this time. Try again in a minute.') }
  return done(back, verdict === 'verified' ? 'AI check: verified' : 'AI check: notes left below')
}

// ───────────────────────────── moving through QA
export async function moveAction(id: string, to: string) {
  const me = await requireAgency()
  const back = await itemPath(id)
  await step(back, () => moveItem(me, id, to))
  return done(back, 'Updated')
}

// My work → Images needed's pop-up: the photos ticked from the client's own library go on the draft (only that client's,
// checked in attachLibraryImages), then it's sent to QA1 as the person if nothing else is missing; if something is, it
// stays at Writing (and shows under Fixes needed) with what. Changing images takes Edit on the deliverable or Image
// library: Edit, like the deliverable's own picker; sending it on takes Edit on the deliverable (submitItem checks).
export async function photosAndSend(id: string, fd: FormData) {
  const back = '/seo/work?show=images'
  const me = await requireAgency()
  const it = isId(id) ? await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) }) : undefined
  if (!it) return fail(back, 'That deliverable no longer exists.')
  const r = itemRights(me, it.kind, it.status)
  if (!r.open || !(r.edit || can(me, 'images', 'edit'))) return fail(back, 'You can’t change this deliverable’s images.')
  const ids = [...new Set(fd.getAll('pick').map(String))].filter(isId).slice(0, 20)
  if (!ids.length) return fail(`${back}&pick=${id}`, 'Tick a photo first.')
  const added = await attachLibraryImages(id, it.clientId, ids, me.id)
  if (!added) return fail(`${back}&pick=${id}`, 'Those photos aren’t in this client’s library any more.')
  return sendWithPhotos(me, it, r.edit, added, back)
}

// after photos went on a draft at Writing: send it to QA1 when the person may, else just say how many went on
async function sendWithPhotos(me: Awaited<ReturnType<typeof requireAgency>>, it: { id: string; status: string }, edit: boolean, added: number, back: string, extra = '') {
  const photos = `${added} ${added === 1 ? 'photo' : 'photos'} added${extra}`
  if (it.status !== 'drafting' || !edit) return done(back, `${photos}.`)
  try {
    const sent = await submitItem(me, it.id)
    aiCheckSoon(sent)
    return done(back, `${photos} and sent to QA1.`)
  } catch (e) {
    if (e instanceof WorkflowError) return done(back, `${photos}. It stays at Writing: ${e.message}`)
    throw e
  }
}

// Images needed → From the live site: the ticked photos from a page of the client's own website go in their library
// (the hub's own copy, tagged Website, each remembered by its address so it's never brought in twice), then on the draft,
// which goes to QA1 like Choose photo. Only photos the page really shows (read again here), at most 10, and only for
// people who may add to the library (Image library: Edit).
export async function photosFromSite(id: string, fd: FormData) {
  const me = await requireAgency()
  const it = isId(id) ? await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) }) : undefined
  const back = '/seo/work?show=images'
  if (!it) return fail(back, 'That deliverable no longer exists.')
  const r = itemRights(me, it.kind, it.status)
  if (!r.open || !can(me, 'images', 'edit')) return fail(back, 'Adding photos to the library needs Image library: Edit.')
  const client = await db.query.clients.findFirst({ where: eq(clients.id, it.clientId), columns: { website: true } })
  const page = sitePage(String(fd.get('page') ?? ''), client?.website)
  const here = `${back}&pick=${id}&site=${'url' in page ? encodeURIComponent(page.url) : ''}`
  if ('error' in page) return fail(here, page.error)
  const picks = [...new Set(fd.getAll('pick').map(String))].slice(0, 10)
  if (!picks.length) return fail(here, 'Tick a photo first.')
  let onPage: { url: string; alt: string | null }[]
  try { onPage = await scanPage(page.url) } catch (e) { return fail(here, e instanceof LinkError ? e.message : 'The page couldn’t be read.') }
  const chosen = onPage.filter((p) => picks.includes(p.url))
  if (!chosen.length) return fail(here, 'Those photos aren’t on the page any more.')
  const tag = await libraryTagId(db, it.clientId, 'Website')
  const ids: string[] = []
  const failed: string[] = []
  for (const p of chosen) {
    const ref = `site:${p.url.slice(0, 900)}`
    try {
      const [had] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, it.clientId), eq(libraryImages.sourceRef, ref), isNull(libraryImages.archivedAt))).limit(1)
      if (had) { ids.push(had.id); continue }
      const got = await downloadImage(p.url)
      const problem = imageProblem(got.bytes, got.contentType)
      if (problem) { failed.push(problem); continue }
      const [dup] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, it.clientId), eq(libraryImages.contentSha256, sha256(got.bytes)), isNull(libraryImages.archivedAt))).limit(1)
      if (dup) { ids.push(dup.id); continue }
      const name = cleanFileName(got.fileName)
      const saved = await saveLibraryFile(db, it.clientId, got.bytes, { uploadedBy: me.id, originalName: name })
      const [img] = await db.insert(libraryImages).values({ clientId: it.clientId, ...saved, originalName: name, altText: p.alt, uploadedBy: me.id, sourceRef: ref })
        .onConflictDoNothing().returning({ id: libraryImages.id })
      if (!img) continue
      await db.insert(libraryImageTags).values({ imageId: img.id, tagId: tag }).onConflictDoNothing()
      ids.push(img.id)
    } catch (e) {
      if (e instanceof LinkError || e instanceof ImageError) { failed.push(e.message); continue }
      throw e
    }
  }
  if (!ids.length) return fail(here, `None of them could be brought in: ${failed[0] ?? 'try another photo'}`)
  const added = await attachLibraryImages(id, it.clientId, ids, me.id)
  revalidatePath(`/seo/clients`)
  return sendWithPhotos(me, it, r.edit, added, back, failed.length ? ` (${failed.length} couldn’t be brought in)` : '')
}

// the writer sending it on: to QA1 (SEO, as its workflow says), Diego (marketing), or back to the client after their changes
export async function submitAction(id: string) {
  const me = await requireAgency()
  const back = await itemPath(id)
  const it = await step(back, () => submitItem(me, id))
  aiCheckSoon(it) // sent to QA1: the AI checks it against the strategy brief
  return done(back, it.status === 'client_review' ? 'Sent back to the client' : 'Sent to QA')
}

// a QA "session": after a decision, open the next item waiting at the same stage (same client and month filters) that
// this person can check (QA1 skips the ones they sent to QA themselves)
async function nextInQueue(status: string, hub: Hub, c: string, m: string, after: string) {
  const me = await requireAgency()
  const rows = await db.select({ id: contentItems.id, status: contentItems.status, workflowId: contentItems.workflowId, workflowVersion: contentItems.workflowVersion }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(contentItems.status, status), inArray(contentItems.kind, HUB_KINDS[hub]), c ? eq(clients.slug, c) : undefined, toPeriod(m) ? eq(contentItems.period, toPeriod(m)!) : undefined))
    .orderBy(clients.name, contentItems.period, sql`${contentItems.publishDate} nulls last`, contentItems.slot, contentItems.updatedAt)
  const left = rows.filter((r) => r.id !== after)
  if (hub === 'marketing') return left[0]?.id ?? null
  const all = await flows(), writers = await writersOf(left.map((r) => r.id), all)
  return left.find((r) => { const f = flowOf(all, r), st = f && stepOf(f, r.status); return !!st && ownsStep(me, st, writers.get(r.id) ?? null) })?.id ?? null
}
const runQuery = (fd: FormData) => `run=${str(fd, 'run')}&c=${encodeURIComponent(str(fd, 'c'))}&m=${encodeURIComponent(str(fd, 'm'))}`
async function runBack(fd: FormData, id: string) {
  return str(fd, 'run') ? `${await itemPath(id)}?${runQuery(fd)}` : itemPath(id)
}
async function afterReview(fd: FormData, id: string, hub: Hub, status: string, msg: string): Promise<never> {
  const run = str(fd, 'run'), base = HUB_BASE[hub]
  if (!run) return done(await itemPath(id), msg)
  const next = await nextInQueue(status, hub, str(fd, 'c'), str(fd, 'm'), id)
  if (!next) return done(qaHome(base, run, str(fd, 'c'), str(fd, 'm')), `${msg}. That was the last one waiting.`)
  return done(`${base}/items/${next}?${runQuery(fd)}`, msg)
}

// QA1, QA2 or Final QA on an SEO deliverable (stage = the step's key)
export async function reviewAction(id: string, stage: string, fd: FormData) {
  const me = await requireAgency()
  const passed = fd.get('decision') === 'pass'
  const r = await step(await runBack(fd, id), () => reviewItem(me, id, stage, passed, fd.getAll('tick').map(Number), str(fd, 'comment')))
  const waiting = r.status === 'client_review' ? 'Sent to the client' : r.status === 'approved' ? 'Approved' : `Passed to ${r.next}`
  return afterReview(fd, id, 'seo', r.was, passed ? waiting : 'Sent back to the writer')
}

// Diego's check on marketing deliverables
export async function marketingQaAction(id: string, fd: FormData) {
  const me = await requireAgency()
  const passed = fd.get('decision') === 'pass'
  const it = await step(await runBack(fd, id), () => marketingReview(me, id, passed, fd.getAll('tick').map(Number), str(fd, 'comment')))
  return afterReview(fd, id, 'marketing', 'internal_qa', !passed ? 'Sent back' : it.status === 'approved' ? 'Approved' : 'Sent to the client')
}

export async function recordClientDecision(id: string, fd: FormData) {
  const me = await requireAgency()
  const d = fd.get('decision') === 'approved' ? 'approved' : 'changes_requested'
  const back = await itemPath(id)
  await step(back, () => clientDecision(me, id, d, str(fd, 'comment')))
  return done(back, d === 'approved' ? 'Approval recorded' : 'Change request recorded')
}

export async function undoAction(id: string) {
  const me = await requireAgency()
  const back = await itemPath(id)
  await step(back, () => undoLast(me, id))
  return done(back, 'Undone')
}

// ───────────────────────────── planning a month
export async function planMonth(clientId: string, hub: Hub, fd: FormData) {
  const me = await requireAccess(hubPage(hub, 'calendar'))
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) })
  const m = toPeriod(str(fd, 'month'))
  if (!c || !m) return fail(HUB_BASE[hub], 'Pick a client and month.')
  const base = `${HUB_BASE[hub]}/clients/${c.slug}`, back = `${base}/plan?m=${m.slice(0, 7)}`
  const used = new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, clientId))).map((r) => normKw(r.k)).filter(Boolean))
  const rows: (typeof contentItems.$inferInsert)[] = []
  let skipped = 0
  // each new blog keyword's search intent, chosen with the client while planning: { normalised keyword: intent }
  let intents: Record<string, unknown> = {}
  try { const j = JSON.parse(String(fd.get('intents') ?? '{}')); if (j && typeof j === 'object' && !Array.isArray(j)) intents = j } catch { /* none chosen */ }
  for (const t of typesFor(c, hub)) {
    const lines = parsePlanLines(String(fd.get(`plan_${t.kind}`) ?? ''))
    let slot = t.kind === 'gbp' ? ((await db.select({ s: max(contentItems.slot) }).from(contentItems).where(and(eq(contentItems.clientId, clientId), eq(contentItems.kind, 'gbp'), eq(contentItems.period, m))))[0]?.s ?? 0) : 0
    for (const l of lines) {
      if (hub === 'seo' && t.kind !== 'gbp' && used.has(normKw(l.keyword))) { skipped++; continue }
      used.add(normKw(l.keyword))
      rows.push(t.kind === 'gbp'
        ? { clientId, kind: 'gbp', period: m, slot: ++slot, body: l.title ? `${l.keyword}\n\n${l.title}` : l.keyword, createdBy: me.id }
        : { clientId, kind: t.kind, period: m, keyword: l.keyword, title: l.title, createdBy: me.id,
          intent: hub === 'seo' && hasIntent(t.kind) ? cleanIntent(String(intents[normKw(l.keyword)] ?? '')) : null })
    }
  }
  const carry = fd.getAll('carry').map(String).filter(isId)
  if (!rows.length && !carry.length) return fail(back, skipped ? 'Every keyword was already used.' : 'Nothing to add yet.')
  const ids: string[] = []
  await db.transaction(async (tx) => {
    const added = rows.length ? (await tx.insert(contentItems).values(rows).returning({ id: contentItems.id })).map((r) => r.id) : []
    ids.push(...added)
    await logEvents(tx, added.map((itemId) => ({ itemId, type: 'created', byUser: me.id, note: 'Monthly plan' })))
    if (carry.length) {
      const moved = await tx.update(contentItems).set({ period: m, publishDate: null, updatedAt: new Date() })
        .where(and(eq(contentItems.clientId, clientId), inArray(contentItems.id, carry), inArray(contentItems.status, PLAN_OPEN))).returning({ id: contentItems.id })
      ids.push(...moved.map((r) => r.id))
      await logEvents(tx, moved.map((r) => ({ itemId: r.id, type: 'edited', byUser: me.id, fields: ['Month'], note: `Moved to ${m.slice(0, 7)}` })))
    }
    if (fd.get('spread') === 'on' && ids.length) {
      const days = spreadDays(m, ids.length)
      for (const [n, id] of ids.entries()) await tx.update(contentItems).set({ publishDate: days[n] }).where(eq(contentItems.id, id))
      await logEvents(tx, ids.map((itemId, n) => ({ itemId, type: 'edited', byUser: me.id, fields: ['Publish date'], note: days[n] })))
    }
  })
  return done(`${base}/${hub === 'seo' ? 'calendar' : 'creative'}?m=${m.slice(0, 7)}`, `${rows.length} added${carry.length ? `, ${carry.length} moved in` : ''}${skipped ? ` · ${skipped} already used, skipped` : ''}`)
}

// spread items without a date across a month's weekdays
export async function spreadAction(ids: string[], month: string, back: string) {
  const me = await requireAgency()
  const m = toPeriod(month), list = ids.filter(isId)
  if (!m || !list.length) return fail(back, 'Nothing to spread.')
  // dates are Publishing: Edit (Marketing Hub for marketing deliverables)
  const kinds = await db.select({ kind: contentItems.kind }).from(contentItems).where(inArray(contentItems.id, list))
  if (kinds.some((k) => !can(me, isMkt(k.kind) ? 'marketing' : 'publishing', 'edit'))) return fail(back, 'Setting dates needs Publishing: Edit.')
  const days = spreadDays(m, list.length)
  for (const [n, id] of list.entries()) {
    const set = await db.update(contentItems).set({ publishDate: days[n], updatedAt: new Date() }).where(and(eq(contentItems.id, id), isNull(contentItems.publishDate))).returning({ id: contentItems.id })
    if (set.length) await logEvent(db, { itemId: id, type: 'edited', byUser: me.id, fields: ['Publish date'], note: days[n] })
  }
  return done(back, `${list.length} dated across the month`)
}

// a publish date from the Publishing page (approved items only: once it's scheduled the date is set where it's published)
export async function setPublishDate(id: string, back: string, fd: FormData) {
  const { me, it } = await guard(id, (r) => r.publish)
  const d = str(fd, 'date')
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return fail(back, 'That isn’t a date.')
  const r = await db.update(contentItems).set({ publishDate: d || null, updatedAt: new Date() }).where(and(eq(contentItems.id, id), eq(contentItems.status, 'approved'))).returning({ id: contentItems.id })
  if (!r.length) return fail(back, 'Couldn’t change it: it’s already scheduled or published.')
  if ((it.publishDate ?? '') !== d) await logEvent(db, { itemId: id, type: 'edited', byUser: me.id, fields: ['Publish date'], note: d || 'removed' })
  return done(back, d ? 'Date set' : 'Date removed')
}

// the live address, from the deliverable page: publishers add it when the page goes up (they can't edit the deliverable).
// On an approved or scheduled page it also marks it published, for someone with Publishing: Edit.
export async function setLiveUrl(id: string, fd: FormData) {
  const { me, it, r } = await guard(id, (r) => r.publish || r.edit)
  if (it.kind === 'gbp' || isMkt(it.kind) || !['approved', 'scheduled', 'published', 'optimized'].includes(it.status)) return fail(itemHref(it), 'The live URL goes on once it’s approved.')
  const url = cleanUrl(str(fd, 'liveUrl').slice(0, 2000))
  if (!url || /\s/.test(url)) return fail(itemHref(it), 'Paste the page’s full web address.')
  await db.update(contentItems).set({ liveUrl: url, updatedAt: new Date() }).where(eq(contentItems.id, id))
  if (url !== it.liveUrl) await logEvent(db, { itemId: id, type: 'live_url', byUser: me.id, note: url })
  if (['approved', 'scheduled'].includes(it.status)) {
    if (!r.publish) return done(itemHref(it), 'Live URL saved. Someone with Publishing: Edit marks it published.')
    try { await moveItem(me, id, 'published') } catch (e) { if (e instanceof WorkflowError) return fail(itemHref(it), `Live URL saved, but it couldn’t be marked published: ${e.message}`); throw e }
    return done(itemHref(it), 'Live URL saved and marked published')
  }
  return done(itemHref(it), 'Live URL saved')
}

// ───────────────────────────── tasks
function readTask(fd: FormData) {
  const client = str(fd, 'clientId'), who = str(fd, 'assigneeId'), item = str(fd, 'itemId'), due = str(fd, 'due')
  return { title: str(fd, 'title').slice(0, 200), notes: orNull(str(fd, 'notes')), clientId: isId(client) ? client : null, assigneeId: who || null, itemId: isId(item) ? item : null, due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null }
}
export async function createTask(back: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const t = readTask(fd)
  if (!t.title) return fail(back, 'Give the task a name.')
  await db.insert(tasks).values({ ...t, createdBy: me.id })
  return done(back.replace(/[?&]new=1/, ''), 'Task added')
}
export async function updateTask(id: string, base: string, fd: FormData) {
  await requireSuperAdmin()
  const t = readTask(fd), status = (['todo', 'doing', 'done'] as const).find((s) => s === str(fd, 'status')) ?? 'todo'
  if (!t.title) return fail(`${base}/${id}`, 'Give the task a name.')
  const [was] = await db.select({ status: tasks.status }).from(tasks).where(eq(tasks.id, id))
  await db.update(tasks).set({ ...t, status, updatedAt: new Date(), ...(status !== was?.status ? { doneAt: status === 'done' ? new Date() : null } : {}) }).where(eq(tasks.id, id))
  return done(`${base}/${id}`, 'Task saved')
}
export async function moveTask(id: string, status: 'todo' | 'doing' | 'done', back: string) {
  await requireSuperAdmin()
  await db.update(tasks).set({ status, updatedAt: new Date(), doneAt: status === 'done' ? new Date() : null }).where(eq(tasks.id, id))
  return done(back, status === 'done' ? 'Done ✓' : 'Moved')
}
export async function deleteTask(id: string, base: string) {
  await requireSuperAdmin()
  await db.delete(tasks).where(eq(tasks.id, id))
  return done(base, 'Task deleted')
}

// ───────────────────────────── strategy
const stratPath = async (clientId: string) => `/seo/clients/${(await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { slug: true } }))?.slug}/strategy`
// sections change only while the strategy is with the writer (src/lib/docflow.ts); QA and the client read the copy sent
const unlocked = async (clientId: string) => { const why = await strategyLocked(clientId); if (why) fail(await stratPath(clientId), why) }

export async function addSection(clientId: string) {
  const me = await requireAccess('strategy')
  if (!isId(clientId)) return fail('/seo', 'That client no longer exists.')
  await unlocked(clientId)
  const [{ p }] = await db.select({ p: max(strategySections.position) }).from(strategySections).where(eq(strategySections.clientId, clientId))
  const [s] = await db.insert(strategySections).values({ clientId, position: (p ?? -1) + 1, title: 'New section', updatedBy: me.id }).returning({ id: strategySections.id })
  return done(`${await stratPath(clientId)}?edit=${s.id}#s-${s.id}`, 'Section added')
}
// "AI checker": turn the client's full strategy into the short brief the AI check reads
export async function aiBriefAction(clientId: string) {
  const me = await requireAccess('strategy')
  if (!isId(clientId)) return fail('/seo', 'That client no longer exists.')
  const back = await stratPath(clientId)
  try { await makeBrief(db, clientId, me.id) }
  catch (e) { console.error('AI brief failed', e); return fail(back, e instanceof AiError ? e.message : 'The AI checker didn’t work this time. Try again in a minute.') }
  return done(`${back}#ai-brief`, 'AI checker brief ready')
}
// a person correcting the brief by hand
export async function saveAiBrief(clientId: string, fd: FormData) {
  const me = await requireAccess('strategy')
  if (!isId(clientId)) return fail('/seo', 'That client no longer exists.')
  const back = await stratPath(clientId), body = String(fd.get('body') ?? '').trim().slice(0, 60000)
  if (!body) return fail(`${back}?edit=brief#ai-brief`, 'The brief can’t be empty. Press AI checker to make a new one.')
  const updated = await db.update(strategyBriefs).set({ body, updatedAt: new Date(), updatedBy: me.id, editedByHand: true }).where(eq(strategyBriefs.clientId, clientId)).returning({ id: strategyBriefs.clientId })
  if (!updated.length) return fail(back, 'Press AI checker to make the brief first.')
  return done(`${back}#ai-brief`, 'Brief saved')
}

export async function saveSection(id: string, fd: FormData) {
  const me = await requireAccess('strategy')
  const s = await db.query.strategySections.findFirst({ where: eq(strategySections.id, id) })
  if (!s) return fail('/seo', 'That section no longer exists.')
  await unlocked(s.clientId)
  const back = await stratPath(s.clientId), title = str(fd, 'title').slice(0, 200), body = String(fd.get('body') ?? '').slice(0, 200000)
  if (!title) return fail(`${back}?edit=${id}`, 'Give the section a title.')
  await db.transaction(async (tx) => {
    if (s.title !== title || s.body !== body) await tx.insert(strategyRevisions).values({ sectionId: id, title: s.title, body: s.body, savedBy: s.updatedBy })
    await tx.update(strategySections).set({ title, body, clientVisible: fd.get('clientVisible') === 'on', updatedAt: new Date(), updatedBy: me.id }).where(eq(strategySections.id, id))
  })
  return done(`${back}#s-${id}`, 'Section saved')
}
export async function moveSection(id: string, dir: -1 | 1) {
  await requireAccess('strategy')
  const s = await db.query.strategySections.findFirst({ where: eq(strategySections.id, id) })
  if (!s) return fail('/seo', 'That section no longer exists.')
  await unlocked(s.clientId)
  const all = await db.select({ id: strategySections.id }).from(strategySections).where(eq(strategySections.clientId, s.clientId)).orderBy(asc(strategySections.position))
  const at = all.findIndex((x) => x.id === id), to = at + dir
  if (to >= 0 && to < all.length) { [all[at], all[to]] = [all[to], all[at]]; for (const [n, x] of all.entries()) await db.update(strategySections).set({ position: n }).where(eq(strategySections.id, x.id)) }
  return done(`${await stratPath(s.clientId)}#s-${id}`, 'Moved')
}
export async function deleteSection(id: string) {
  await requireAccess('strategy')
  const s = await db.query.strategySections.findFirst({ where: eq(strategySections.id, id) })
  if (!s) return fail('/seo', 'That section no longer exists.')
  await unlocked(s.clientId)
  await db.delete(strategySections).where(eq(strategySections.id, id))
  return done(await stratPath(s.clientId), 'Section deleted')
}
export async function addStrategyComment(sectionId: string, fd: FormData) {
  const me = await requireAccess('strategy')
  const s = await db.query.strategySections.findFirst({ where: eq(strategySections.id, sectionId) })
  const body = str(fd, 'body').slice(0, 5000)
  if (!s) return fail('/seo', 'That section no longer exists.')
  if (!body) return fail(await stratPath(s.clientId), 'Write a comment first.')
  await db.insert(strategyComments).values({ sectionId, clientId: s.clientId, authorId: me.id, authorName: personName(me), fromTeam: true, body })
  return done(`${await stratPath(s.clientId)}#s-${sectionId}`, 'Comment added')
}
export async function resolveStrategyComment(id: string, resolve: boolean) {
  const me = await requireAccess('strategy')
  const [n] = await db.update(strategyComments).set(resolve ? { resolvedAt: new Date(), resolvedBy: me.id } : { resolvedAt: null, resolvedBy: null }).where(eq(strategyComments.id, id)).returning()
  if (!n) return fail('/seo', 'That comment no longer exists.')
  return done(`${await stratPath(n.clientId)}#s-${n.sectionId}`, resolve ? 'Resolved' : 'Reopened')
}
