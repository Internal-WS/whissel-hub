// The deliverable flow (src/lib/workflow.ts and friends): Ready to write and back, Writing starting by itself, the photo
// check before QA1, the connector's queue and live URL, the nightly publish-on-date job and the one-time tidy.
// Run with `pnpm test`. Uses the local database from .env: a throwaway client, deleted at the end.
import 'dotenv/config'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, desc, eq } from 'drizzle-orm'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { db } from '../src/db'
import { clients, contentImages, contentItems, libraryImages, statusLog, users, workflows } from '../src/db/schema'
import { WorkflowError, backToPlan, moveItem, startWriting, submitItem, toReady } from '../src/lib/workflow'
import { hubServer } from '../src/lib/connector'
import { planState, thisMonth } from '../src/lib/seo'
import { publishDue } from '../src/jobs/publishDue'
import { applyTidy, planTidy } from '../src/jobs/workTidy'

process.env.SENTRY_DSN = ''
process.env.STORAGE_DRIVER = 'disk'
type Me = Parameters<typeof hubServer>[0]
type Item = typeof contentItems.$inferSelect

const tag = Date.now().toString(36)
let me: Me
let client: typeof clients.$inferSelect
let photo: typeof libraryImages.$inferSelect
const month = thisMonth()
let n = 0
const item = async (v: Partial<typeof contentItems.$inferInsert> = {}): Promise<Item> =>
  (await db.insert(contentItems).values({ clientId: client.id, kind: 'blog', period: month, keyword: `zz flow ${tag} ${++n}`, intent: 'informational', ...v }).returning())[0]
const get = async (id: string) => (await db.query.contentItems.findFirst({ where: eq(contentItems.id, id) }))!
const lastLog = async (id: string) => (await db.select().from(statusLog).where(eq(statusLog.itemId, id)).orderBy(desc(statusLog.id)).limit(1))[0]
const article = 'Intro paragraph about kitchens.\n\n# Why it matters\n\nMore text here.'

before(async () => {
  const [admin] = await db.select().from(users).where(eq(users.agencyRole, 'super_admin')).limit(1)
  assert.ok(admin, 'the local database needs a super admin (pnpm db:seed)')
  me = { ...admin, memberships: [] } as Me
  ;[client] = await db.insert(clients).values({ slug: `zz-flow-test-${tag}`, name: `ZZ Flow Test ${tag}` }).returning()
  ;[photo] = await db.insert(libraryImages).values({ clientId: client.id, fileName: 'x.webp', previewName: 'x-preview.jpg', originalName: 'x.jpg' }).returning()
})

after(async () => {
  if (client) await db.delete(clients).where(eq(clients.id, client.id))
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end()
})

describe('planning: Ready to write and back', () => {
  test('toReady moves planned keywords with what they need, and logs it', async () => {
    const ok = await item(), noIntent = await item({ intent: null }), written = await item({ content: article }), page = await item({ kind: 'service', intent: null })
    const moved = await toReady(me, [ok.id, noIntent.id, written.id, page.id])
    assert.deepEqual(moved.sort(), [ok.id, page.id].sort())
    const now = await get(ok.id)
    assert.equal(now.status, 'ready')
    assert.equal(now.approvedBy, me.id)
    assert.ok(now.approvedAt)
    assert.equal((await get(noIntent.id)).status, 'planned')
    assert.equal((await get(written.id)).status, 'planned')
    const log = await lastLog(ok.id)
    assert.equal(log.fromStatus, 'planned'); assert.equal(log.toStatus, 'ready'); assert.equal(log.via, 'plan')
  })

  test('backToPlan hands one back with a reason, but not while the API writer is on it', async () => {
    const a = await item(), b = await item()
    await toReady(me, [a.id, b.id])
    await db.update(contentItems).set({ aiStatus: 'writing' }).where(eq(contentItems.id, b.id))
    assert.deepEqual(await backToPlan(me, [a.id, b.id], 'app:Claude', { note: 'Overlaps with /kitchens' }), [a.id])
    const now = await get(a.id)
    assert.equal(now.status, 'planned'); assert.equal(now.aiStatus, 'flagged'); assert.equal(now.aiNote, 'Overlaps with /kitchens')
    assert.equal(now.approvedAt, null); assert.equal(now.approvedBy, null)
    assert.equal((await get(b.id)).status, 'ready')
    // the writer itself can hand back the one it's writing
    assert.deepEqual(await backToPlan(null, [b.id], 'app:Claude API', { note: 'Cannibalization', fromWriter: true }), [b.id])
    assert.equal((await lastLog(b.id)).byUser, null)
  })

  test('Write anyway puts a flagged one back with its note; a plain take-back clears it', async () => {
    const a = await item({ aiStatus: 'flagged', aiNote: 'Overlaps' })
    await toReady(me, [a.id], { force: true })
    let now = await get(a.id)
    assert.equal(now.status, 'ready'); assert.equal(now.aiForce, true); assert.equal(now.aiNote, 'Overlaps'); assert.equal(now.aiStatus, null)
    await backToPlan(me, [a.id], 'plan')
    now = await get(a.id)
    assert.equal(now.status, 'planned'); assert.equal(now.aiStatus, null); assert.equal(now.aiNote, null); assert.equal(now.aiForce, false)
  })

  test('planState says where a planned keyword is', () => {
    const r = { kind: 'blog', status: 'planned', intent: 'informational', aiStatus: null, content: null }
    assert.equal(planState(r), 'review')
    assert.equal(planState({ ...r, intent: null }), 'needs_intent')
    assert.equal(planState({ ...r, aiStatus: 'flagged' }), 'flagged')
    assert.equal(planState({ ...r, status: 'ready' }), 'ready')
    assert.equal(planState({ ...r, status: 'ready', aiStatus: 'writing' }), 'claude')
    assert.equal(planState({ ...r, status: 'ready', aiStatus: 'failed' }), 'failed')
    assert.equal(planState({ ...r, status: 'drafting' }), 'started')
    assert.equal(planState({ ...r, content: 'x' }), 'started')
  })
})

describe('Writing starts by itself', () => {
  test('the first article moves Ready to write (or Planned) to Writing and clears the queue notes', async () => {
    const a = await item()
    await toReady(me, [a.id])
    await db.update(contentItems).set({ content: article, aiStatus: 'failed', aiNote: 'API was down' }).where(eq(contentItems.id, a.id))
    assert.equal(await startWriting(me, a.id, 'team'), 'drafting')
    const now = await get(a.id)
    assert.equal(now.status, 'drafting'); assert.equal(now.aiStatus, null); assert.equal(now.aiNote, null)
    assert.equal((await lastLog(a.id)).fromStatus, 'ready')
    const p = await item({ content: article })
    assert.equal(await startWriting(me, p.id, 'team'), 'drafting')
  })

  test('nothing moves without an article, or for a blog with no search intent', async () => {
    const empty = await item(), noIntent = await item({ intent: null, content: article })
    assert.equal(await startWriting(me, empty.id, 'team'), 'planned')
    assert.equal(await startWriting(me, noIntent.id, 'team'), 'planned')
    assert.equal(await lastLog(empty.id), undefined)
  })

  test('a GBP post starts with its copy', async () => {
    const g = await item({ kind: 'gbp', keyword: null, intent: null, body: 'Spring tune-ups are booking now.' })
    assert.equal(await startWriting(me, g.id, 'team'), 'drafting')
  })
})

describe('a photo before QA1', () => {
  test('a new page with no photo stays with the writer', async () => {
    const a = await item({ status: 'drafting', content: article })
    await assert.rejects(submitItem(me, a.id), (e: unknown) => e instanceof WorkflowError && /Add a photo first/.test(e.message))
    assert.equal((await get(a.id)).status, 'drafting')
  })

  test('a library photo, or one in the article, lets it go to QA1', async () => {
    const a = await item({ status: 'drafting', content: article })
    await db.insert(contentImages).values({ itemId: a.id, imageId: photo.id })
    assert.equal((await submitItem(me, a.id)).status, 'peer_qa')
    const b = await item({ status: 'drafting' })
    await db.update(contentItems).set({ content: `![A kitchen](/media/${b.id}/kitchen.jpg)\n\n${article}` }).where(eq(contentItems.id, b.id))
    assert.equal((await submitItem(me, b.id)).status, 'peer_qa')
  })

  test('a refresh needs no new photo', async () => {
    const [refresh] = await db.select({ id: workflows.id }).from(workflows).where(eq(workflows.key, 'refresh'))
    assert.ok(refresh, 'the refresh workflow exists')
    const a = await item({ kind: 'service', intent: null, status: 'drafting', content: article, workflowId: refresh.id })
    assert.equal((await submitItem(me, a.id)).status, 'peer_qa')
  })
})

describe('the connector', () => {
  async function connect() {
    const s = hubServer(me, 'Claude')
    const [a, b] = InMemoryTransport.createLinkedPair()
    await s.connect(a)
    const c = new Client({ name: 'test', version: '1.0.0' })
    await c.connect(b)
    return async (name: string, args: Record<string, unknown>) => {
      const r = await c.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean }
      return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text)
    }
  }

  test('the queue is Ready to write; flagging hands it back to Planned', async () => {
    const call = await connect()
    const a = await item(), b = await item()
    await toReady(me, [a.id, b.id])
    const q = await call('list_queue', { client: client.slug })
    const ids = JSON.stringify(q)
    assert.ok(ids.includes(a.id) && ids.includes(b.id), 'both are in the queue')
    const f = await call('flag_keyword', { id: a.id, reason: 'Competes with the kitchens page' })
    assert.equal(f.flagged, true)
    const now = await get(a.id)
    assert.equal(now.status, 'planned'); assert.equal(now.aiStatus, 'flagged')
    assert.equal((await lastLog(a.id)).via, 'app:Claude')
    assert.match((await call('flag_keyword', { id: a.id, reason: 'again' })).error, /isn’t in the writing queue/)
  })

  test('save_draft moves it to Writing; with no matching photo it stays there', async () => {
    const call = await connect()
    const a = await item()
    await toReady(me, [a.id])
    const r = await call('save_draft', { id: a.id, h1: 'Kitchen ideas', article_markdown: `## Why it matters\n\n${article}`, meta_title: 'Kitchen ideas', meta_description: 'Ideas for kitchens.', url_slug: 'kitchen-ideas' })
    assert.ok(!r.error, r.error)
    const now = await get(a.id)
    assert.equal(now.status, 'drafting')
    assert.match(JSON.stringify(r), /stays at Writing/)
  })

  test('saving the live URL on an approved page marks it published, unless asked not to', async () => {
    const call = await connect()
    const a = await item({ status: 'approved', content: article }), b = await item({ status: 'approved', content: article })
    const r = await call('save_live_url', { id: a.id, live_url: 'https://example.com/kitchen-ideas' })
    assert.ok(!r.error, r.error)
    assert.equal((await get(a.id)).status, 'published')
    await call('save_live_url', { id: b.id, live_url: 'https://example.com/other', mark_published: false })
    const nowB = await get(b.id)
    assert.equal(nowB.status, 'approved'); assert.equal(nowB.liveUrl, 'https://example.com/other')
  })
})

describe('publishing finishes itself', () => {
  test('the nightly job publishes scheduled work whose date has come, with its live URL', async () => {
    const due = await item({ status: 'scheduled', content: article, publishDate: '2026-12-01', liveUrl: 'https://example.com/a' })
    const noUrl = await item({ status: 'scheduled', content: article, publishDate: '2026-12-01' })
    const later = await item({ status: 'scheduled', content: article, publishDate: '2027-01-15', liveUrl: 'https://example.com/b' })
    const gbp = await item({ kind: 'gbp', keyword: null, intent: null, body: 'Post', status: 'scheduled', publishDate: '2026-12-01' })
    assert.equal(await publishDue(db, '2026-12-10', { clientId: client.id }), 2)
    assert.equal((await get(due.id)).status, 'published')
    assert.equal((await get(gbp.id)).status, 'published')
    assert.equal((await get(noUrl.id)).status, 'scheduled')
    assert.equal((await get(later.id)).status, 'scheduled')
    const log = await lastLog(due.id)
    assert.equal(log.via, 'nightly'); assert.equal(log.byUser, null); assert.equal(log.fromStatus, 'scheduled')
    assert.equal((await get(due.id)).publishedAt?.toISOString().slice(0, 10), '2026-12-01')
    assert.equal(await publishDue(db, '2026-12-10', { clientId: client.id }), 0)
  })

  test('marking published by hand still needs the live URL', async () => {
    const a = await item({ status: 'approved', content: article })
    await assert.rejects(moveItem(me, a.id, 'published'), WorkflowError)
  })
})

describe('the one-time tidy', () => {
  test('previews, then makes each change once and logs it', async () => {
    const [other] = await db.insert(clients).values({ slug: `zz-flow-test-b-${tag}`, name: `ZZ Flow Test B ${tag}` }).returning()
    try {
      const live = await item({ status: 'scheduled', content: article, liveUrl: 'https://example.com/live', publishDate: '2026-11-03' })
      const opt = await item({ status: 'optimized', content: article })
      const sent = await item({ status: 'drafting', approvedAt: new Date(), approvedBy: me.id, aiStatus: 'written' })
      const sentNoIntent = await item({ status: 'drafting', intent: null, approvedAt: new Date(), approvedBy: me.id })
      const started = await item({ status: 'drafting', content: article })
      const untouched = (await db.insert(contentItems).values({ clientId: other.id, kind: 'blog', period: month, keyword: 'zz other', status: 'optimized' }).returning())[0]
      const plan = await planTidy(db, '2026-12-10', { clientIds: [client.id] })
      const by = new Map(plan.map((c) => [c.id, c]))
      assert.equal(by.get(live.id)?.to, 'published')
      assert.equal(by.get(opt.id)?.to, 'published')
      assert.equal(by.get(sent.id)?.to, 'ready')
      assert.equal(by.get(sentNoIntent.id)?.to, 'planned')
      assert.equal(by.has(started.id), false)
      assert.equal(by.has(untouched.id), false)
      assert.equal(await applyTidy(db, plan), plan.length)
      const l = await get(live.id)
      assert.equal(l.status, 'published'); assert.equal(l.publishedAt?.toISOString().slice(0, 10), '2026-11-03')
      assert.equal((await get(sent.id)).status, 'ready'); assert.equal((await get(sent.id)).aiStatus, null)
      const s2 = await get(sentNoIntent.id)
      assert.equal(s2.status, 'planned'); assert.equal(s2.approvedAt, null)
      assert.equal((await lastLog(opt.id)).via, 'tidy')
      assert.equal((await get(untouched.id)).status, 'optimized')
      assert.equal((await planTidy(db, '2026-12-10', { clientIds: [client.id] })).filter((c) => [live.id, opt.id, sent.id, sentNoIntent.id].includes(c.id)).length, 0)
    } finally {
      await db.delete(clients).where(eq(clients.id, other.id))
    }
  })
})

// nothing left behind by a step that should have refused
test('no status_log rows from refused moves', async () => {
  const rows = await db.select({ id: statusLog.id }).from(statusLog).innerJoin(contentItems, eq(contentItems.id, statusLog.itemId))
    .where(and(eq(contentItems.clientId, client.id), eq(statusLog.toStatus, 'peer_qa'), eq(statusLog.fromStatus, 'drafting')))
  assert.equal(rows.length, 3)
})
