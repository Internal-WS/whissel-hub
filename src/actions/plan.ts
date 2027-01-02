'use server'
// The Plan page's own actions, both needing Content calendar: Edit:
// - closing past months: SEO deliverables from earlier months that never got past writing (Planned, Ready to write or
//   Writing) move to this month, or, if nobody started them, are deleted (Edit on each kind of deliverable too);
// - adding topics under a client's months (src/views/MonthSheet.tsx), and keywords from the client's strategy calendar
//   ("Choose from strategy", src/views/FromStrategy.tsx).
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, inArray, lt, max } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentItems } from '@/db/schema'
import { requireAccess, itemRights } from '@/lib/perm'
import { strategyToPlan } from '@/lib/docflow'
import { strategyKeywords } from '@/lib/strategyKeywords'
import { flows } from '@/lib/workflow'
import { flowChoices } from '@/lib/flow'
import { withFlash } from '@/lib/flash'
import { SEO_KINDS } from '@/lib/format'
import { NOT_STARTED, PLAN_OPEN, cleanIntent, hasIntent, monthLabel, normKw, parsePlanLines, thisMonth, toPeriod, typesFor } from '@/lib/seo'
import { logEvents } from '@/lib/events'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/', 'layout'); redirect(withFlash(path, key, msg)) }
const safeBack = (from: unknown) => (typeof from === 'string' && /^\/seo\/(plan|work|clients\/[\w-]+\/[\w-]+)(\?[\w=&%.+-]*)?$/.test(from) ? from : '/seo')
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// the button pressed says what and which: move=<id>|all or delete=<id>|all (all = every id the panel listed)
export async function closeMonth(from: string, fd: FormData) {
  const me = await requireAccess('calendar', 'edit')
  const to = safeBack(from)
  const move = String(fd.get('move') ?? ''), del = String(fd.get('delete') ?? '')
  const pick = move || del
  const ids = (pick === 'all' ? fd.getAll('listed').map(String) : [pick]).filter(isId).slice(0, 2000)
  if (!ids.length) go(to, 'err', 'Nothing to change.')
  const now = thisMonth()
  const rows = (await db.select({ id: contentItems.id, kind: contentItems.kind, status: contentItems.status, content: contentItems.content })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(inArray(contentItems.id, ids), eq(clients.active, true), inArray(contentItems.kind, SEO_KINDS), inArray(contentItems.status, PLAN_OPEN), lt(contentItems.period, now))))
    .filter((r) => itemRights(me, r.kind, r.status).edit)

  if (move) {
    if (!rows.length) go(to, 'err', 'Nothing to move: they’ve moved on, or changing them needs Edit on that kind of deliverable.')
    await db.transaction(async (tx) => {
      await tx.update(contentItems).set({ period: now, publishDate: null, updatedAt: new Date() }).where(inArray(contentItems.id, rows.map((r) => r.id)))
      await logEvents(tx, rows.map((r) => ({ itemId: r.id, type: 'edited', byUser: me.id, fields: ['Month'], note: `Moved to ${now.slice(0, 7)}` })))
    })
    go(to, 'ok', `${plural(rows.length, 'deliverable')} moved to ${monthLabel(now)}.`)
  }

  // deleting: only ones nobody started (Planned or Ready to write, no article)
  const gone = rows.filter((r) => NOT_STARTED.includes(r.status) && !(r.content ?? '').trim())
  if (!gone.length) go(to, 'err', 'Nothing to delete: only deliverables nobody has started can be deleted here.')
  await db.delete(contentItems).where(and(inArray(contentItems.id, gone.map((r) => r.id)), inArray(contentItems.status, NOT_STARTED)))
  const kept = rows.length - gone.length
  go(to, 'ok', `${plural(gone.length, 'deliverable')} deleted.${kept ? ` ${kept} ${kept === 1 ? 'was' : 'were'} already started, so ${kept === 1 ? 'it stays' : 'they stay'}.` : ''}`)
}

// the keywords ticked on "From strategy" (by their normalised keyword). Everything else (keyword, type, working title,
// URL slug, blog intent, whether the page is live already) is read from the strategy again here, never taken from the
// form. Keywords the client already has, or whose type the client doesn't use, are skipped. With no month (the client's
// "Choose from strategy" page) each goes in its own calendar month, or this month if that month has passed.
export async function addFromStrategy(clientId: string, month: string, from: string, fd: FormData) {
  const me = await requireAccess('calendar', 'edit')
  const to = safeBack(from), m = month ? toPeriod(month) : null, now = thisMonth()
  if (!isId(clientId) || (month && !m)) go(to, 'err', 'Pick a client and a month.')
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) })
  if (!c?.active) go(to, 'err', 'That client is archived or no longer exists.')
  const kinds = typesFor(c!, 'seo').map((t) => t.kind).filter((k) => k !== 'gbp')
  const plan = await strategyToPlan(clientId)
  const bank = new Map(strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? thisMonth()).map((k) => [k.key, k]))
  const picks = [...new Set(fd.getAll('pick').map(String))].slice(0, 300)
  if (!picks.length) go(to, 'err', 'Tick the keywords to add first.')
  const used = new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, clientId))).map((r) => normKw(r.k)).filter(Boolean))
  const all = await flows()
  const rows: (typeof contentItems.$inferInsert)[] = []
  let had = 0, noType = 0
  for (const key of picks) {
    const k = bank.get(key)
    if (!k || used.has(key)) { had++; continue }
    // the type picked on the page (for keywords the strategy gives no type the client uses), else the strategy's own
    const chosen = String(fd.get(`type_${key}`) ?? ''), kind = kinds.includes(chosen) ? chosen : k.kind ?? ''
    if (!kinds.includes(kind)) { noType++; continue }
    used.add(key)
    const refresh = k.live ? flowChoices(all, kind).find((f) => f.key === 'refresh') : undefined
    rows.push({
      clientId, kind, period: m ?? (k.month && k.month > now ? k.month : now), keyword: k.keyword, title: k.title, createdBy: me.id,
      urlSlug: k.path?.split('/').filter(Boolean).at(-1)?.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 200) || null,
      intent: kind === 'blog' ? cleanIntent(k.intent ?? '') : null,
      ...(refresh ? { workflowId: refresh.id, workflowVersion: refresh.version } : {}),
    })
  }
  if (!rows.length) go(to, 'err', noType ? 'Nothing to add: choose a type for those keywords first.' : 'Nothing to add: the client already has those keywords.')
  await db.transaction(async (tx) => {
    const added = await tx.insert(contentItems).values(rows).returning({ id: contentItems.id })
    await logEvents(tx, added.map((r) => ({ itemId: r.id, type: 'created', byUser: me.id, note: 'From the strategy' })))
  })
  const skipped = [had && `${plural(had, 'was', 'were')} already planned`, noType && `${noType} had no type chosen`].filter(Boolean).join(', ')
  go(to, 'ok', `${plural(rows.length, 'keyword')} added${m ? ` to ${monthLabel(m)}` : ''}.${skipped ? ` ${skipped}.` : ''}`)
}

// the add row under each of a client's months (keyword, working title, a blog's intent; GBP: the post's idea), or several
// lines at once ("keyword | working title"). Needs Edit on that kind of deliverable; keywords the client already has are skipped.
export async function addTopics(clientId: string, kind: string, from: string, fd: FormData) {
  const me = await requireAccess('calendar', 'edit')
  const to = safeBack(from), m = toPeriod(String(fd.get('month') ?? ''))
  if (!isId(clientId) || !m) go(to, 'err', 'Pick a month.')
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) })
  if (!c?.active || !typesFor(c, 'seo').some((t) => t.kind === kind)) go(to, 'err', 'That client doesn’t have that kind of deliverable.')
  if (!itemRights(me, kind, 'planned').edit) go(to, 'err', 'Adding these needs Edit on that kind of deliverable.')
  // the add row under a month sends one keyword and its working title; a box can send several lines
  const one = String(fd.get('keyword') ?? '').trim(), title = String(fd.get('title') ?? '').trim()
  const lines = parsePlanLines(one ? `${one.replace(/\|/g, ' ')}${title ? ` | ${title}` : ''}` : String(fd.get('lines') ?? '')).slice(0, 100)
  if (!lines.length) go(to, 'err', kind === 'gbp' ? 'Type a post idea, one per line.' : 'Type a keyword, one per line.')
  const used = new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, clientId))).map((r) => normKw(r.k)))
  const intent = hasIntent(kind) ? cleanIntent(String(fd.get('intent') ?? '')) : null
  let slot = kind === 'gbp' ? ((await db.select({ s: max(contentItems.slot) }).from(contentItems).where(and(eq(contentItems.clientId, clientId), eq(contentItems.kind, 'gbp'), eq(contentItems.period, m!))))[0]?.s ?? 0) : 0
  const rows: (typeof contentItems.$inferInsert)[] = []
  let had = 0
  for (const l of lines) {
    if (kind === 'gbp') { rows.push({ clientId, kind, period: m!, slot: ++slot, body: l.title ? `${l.keyword}\n\n${l.title}` : l.keyword, createdBy: me.id }); continue }
    if (used.has(normKw(l.keyword))) { had++; continue }
    used.add(normKw(l.keyword))
    rows.push({ clientId, kind, period: m!, keyword: l.keyword, title: l.title, intent, createdBy: me.id })
  }
  if (!rows.length) go(to, 'err', `${c!.name} already has ${had === 1 ? 'that keyword' : 'those keywords'}.`)
  await db.transaction(async (tx) => {
    const added = await tx.insert(contentItems).values(rows).returning({ id: contentItems.id })
    await logEvents(tx, added.map((r) => ({ itemId: r.id, type: 'created', byUser: me.id, note: 'Plan' })))
  })
  go(to, 'ok', `${plural(rows.length, kind === 'gbp' ? 'post' : 'keyword')} added to ${monthLabel(m!)}.${had ? ` ${had} ${had === 1 ? 'was' : 'were'} already planned.` : ''}`)
}
