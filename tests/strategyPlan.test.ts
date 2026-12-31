// An approved strategy's content calendar going into the plan (src/lib/strategyPlan.ts), through the client's approval
// (strategyDecision in src/lib/docflow.ts). Uses the local database; the test client and its rows are deleted after.
import 'dotenv/config'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { db } from '../src/db'
import { clients, contentItems, itemEvents, strategyRounds, users } from '../src/db/schema'
import { planFromStrategy, STRATEGY_NOTE } from '../src/lib/strategyPlan'
import { strategyDecision } from '../src/lib/docflow'
import { flows } from '../src/lib/workflow'
import { addMonths, spreadDays, thisMonth } from '../src/lib/seo'
import type { Me } from '../src/lib/perm'

process.env.SENTRY_DSN = ''
const MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const tag = Date.now().toString(36)
const m1 = addMonths(thisMonth(), 1), m2 = addMonths(thisMonth(), 2)
// a calendar starting next month, so the test means the same whenever it runs
const calendar = { id: 'cal', clientVisible: true, title: 'Phase 14: Content Calendar', body: `Month 1 = ${MN[+m1.slice(5, 7) - 1]} ${m1.slice(0, 4)}.

| Month | Week | Content Piece | Type | Priority | Primary Keyword |
|---|---|---|---|---|---|
| Month 1 | 1 | /services/kitchens/ (live): Kitchen Renovations | Service Page | 1 | zz kitchen renovation ${tag} |
| Month 1 | 2 | /blog/reno-cost/: How Much Does a Reno Cost? | Blog Post | 2 | zz reno cost ${tag} |
| Month 2 | 1 | /location/etobicoke/: Renovations in Etobicoke | Location Page | 2 | zz renovations etobicoke ${tag} |
| Month 2 | 2 | /blog/tile-ideas/: Tile Ideas | Blog Post | 3 | zz tile ideas ${tag} |
` }

let me: Me
let client: typeof clients.$inferSelect
let round: typeof strategyRounds.$inferSelect
const mid = spreadDays(m1, 1)[0] // where a single blog would go in Month 1 if the day were free

before(async () => {
  const [admin] = await db.select().from(users).where(eq(users.agencyRole, 'super_admin')).limit(1)
  assert.ok(admin, 'the local database needs a super admin (pnpm db:seed)')
  me = { ...admin, memberships: [] } as unknown as Me
  // blogs and service pages, no location pages
  ;[client] = await db.insert(clients).values({ slug: `zz-plan-test-${tag}`, name: `ZZ Plan Test ${tag}`, contentTypes: [{ kind: 'blog', target: 4 }, { kind: 'service', target: 2 }] }).returning()
  await db.insert(contentItems).values([
    { clientId: client.id, kind: 'blog', period: m2, keyword: `ZZ Tile  Ideas ${tag}` }, // already planned (other spacing and case)
    { clientId: client.id, kind: 'blog', period: m1, keyword: `zz dated blog ${tag}`, publishDate: mid }, // a day already taken
  ])
  ;[round] = await db.insert(strategyRounds).values({ clientId: client.id, round: 1, status: 'client_review', sections: [calendar] }).returning()
})

after(async () => {
  if (client) await db.delete(clients).where(eq(clients.id, client.id))
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end()
})

describe('the approved strategy goes into the plan', () => {
  test('nothing before the client approves it', async () => {
    assert.deepEqual(await planFromStrategy(db, client.id, { write: false }), { round: null, rows: [] })
  })

  test('approving adds the calendar as Planned, dated, in its months', async () => {
    const { to, planned } = await strategyDecision(me, round.id, true, '')
    assert.equal(to.status, 'approved')
    assert.equal(planned, 2) // the location page (no such type) and the keyword already planned are left out
    const added = await db.select().from(contentItems).where(and(eq(contentItems.clientId, client.id), eq(contentItems.status, 'planned')))
    const page = added.find((i) => i.keyword === `zz kitchen renovation ${tag}`)!, blog = added.find((i) => i.keyword === `zz reno cost ${tag}`)!
    assert.ok(page && blog)
    for (const i of [page, blog]) {
      assert.equal(i.period, m1)
      assert.ok(i.publishDate?.startsWith(m1.slice(0, 7)))
      assert.ok(new Date(`${i.publishDate}T12:00:00`).getDay() % 6, 'a weekday')
      assert.equal(i.approvedBy, null) // the team still sends it to Ready to write
    }
    assert.notEqual(blog.publishDate, mid, 'kept off the day another blog has')
    assert.equal(blog.urlSlug, 'reno-cost')
    assert.equal(blog.title, 'How Much Does a Reno Cost?')
    const refresh = (await flows()).find((f) => f.key === 'refresh')
    assert.equal(page.workflowId, refresh?.id ?? null, 'a live page goes on Content refresh')
    const [ev] = await db.select().from(itemEvents).where(and(eq(itemEvents.itemId, blog.id), eq(itemEvents.type, 'created')))
    assert.equal(ev.note, `${STRATEGY_NOTE}, version 1`)
    assert.equal(ev.byUser, null)
  })

  test('again, nothing new', async () => {
    const again = await planFromStrategy(db, client.id, { write: true })
    assert.equal(again.round, 1)
    assert.deepEqual(again.rows, [])
  })
})
