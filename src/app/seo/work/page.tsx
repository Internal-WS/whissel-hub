import Link from 'next/link'
import { and, count, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentImages, contentItems, statusLog, tasks } from '@/db/schema'
import { requireAgency, can, itemRights, isSuperAdmin } from '@/lib/perm'
import { queue, seoClients, team } from '@/lib/seoData'
import { flows, writersOf } from '@/lib/workflow'
import { flowOf, stepOf, ownsStep } from '@/lib/flow'
import { docsAt } from '@/lib/docflow'
import { missingForQa } from '@/lib/firstDraft'
import { WRITER_KINDS } from '@/lib/aiWriter'
import { FIXES, addMonths, cap, hasIntent, itemHref, itemName, monthLabel, personName, thisMonth, typeOne, typesFor } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { ByMonth } from '@/components/QueueTable'
import { QaQueue, type QaSP } from '@/views/QaQueue'
import { ClientLogo } from '@/components/ClientLogo'
import { IntentSelect } from '@/components/IntentSelect'
import { approveIds } from '@/actions/aiWriter'
import { MyTasks } from '@/views/Tasks'

// My work: everything waiting on the signed-in person, across clients, each part shown only with the page access it needs:
// fixes on work they wrote, their drafts still at Writing, keywords Ready to write, QA steps they own (deliverables,
// strategies, monthly reports), and planning (Content calendar: Sign off): clients still short of keywords next month, then the planned
// keywords to tick and send to Ready to write (the AI queue on Automations), with a blog's search intent picked in the row.
// Super admins also get their own task board (tasks are super admins only). A tile per part; the chosen one (?show=) opens
// its list below, by default the first with something in it.
export default async function MyWork({ searchParams }: { searchParams: Promise<{ show?: string } & QaSP> }) {
  const sp = await searchParams
  const me = await requireAgency()
  const fl = await flows()
  const people = await team()
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || 'Someone'
  const now = thisMonth()

  // ── work they wrote that came back, and their drafts at Writing
  const writes = can(me, 'content', 'edit') || can(me, 'gbp', 'edit')
  const fixesAll = writes ? await queue([...FIXES]) : []
  const fixWriters = await writersOf(fixesAll.map((r) => r.id), fl)
  const fixes = fixesAll.filter((r) => fixWriters.get(r.id) === me.id && itemRights(me, r.kind, r.status).edit)
  const sentBack = new Map<string, string>()
  if (fixes.length) {
    const log = await db.select({ itemId: statusLog.itemId, byUser: statusLog.byUser }).from(statusLog)
      .where(and(inArray(statusLog.itemId, fixes.map((r) => r.id)), inArray(statusLog.toStatus, FIXES), eq(statusLog.undone, false))).orderBy(desc(statusLog.id))
    for (const e of log) if (!sentBack.has(e.itemId)) sentBack.set(e.itemId, e.byUser ? who(e.byUser) : '')
  }
  // drafts at Writing that they started (the move to Writing was theirs) and haven't sent on
  const drafts = writes ? (await db.select({
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, body: contentItems.body, period: contentItems.period, slot: contentItems.slot,
    content: sql<string>`left(coalesce(${contentItems.content}, ''), 1)`, h1: contentItems.h1, metaTitle: contentItems.metaTitle, metaDescription: contentItems.metaDescription, urlSlug: contentItems.urlSlug,
    clientName: clients.name, contentTypes: clients.contentTypes,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.status, 'drafting'),
      sql`(select ${statusLog.byUser} from ${statusLog} where ${statusLog.itemId} = ${contentItems.id} and ${statusLog.toStatus} = 'drafting' and not ${statusLog.undone} order by ${statusLog.id} desc limit 1) = ${me.id}`))
    .orderBy(contentItems.period, clients.name)).filter((r) => itemRights(me, r.kind, r.status).edit) : []
  const photos = new Map((drafts.length ? await db.select({ itemId: contentImages.itemId, n: count() }).from(contentImages).where(inArray(contentImages.itemId, drafts.map((r) => r.id))).groupBy(contentImages.itemId) : []).map((x) => [x.itemId, x.n]))
  const needs = (r: (typeof drafts)[number]) => [...(photos.get(r.id) || r.kind === 'refresh' ? [] : ['a photo']), ...missingForQa(r)]

  // the deliverables in some statuses that also meet a condition, as QA-page rows (active clients only)
  const pick = async (statuses: string[], ...where: (SQL | undefined)[]) => {
    const ids = new Set((await db.select({ id: contentItems.id }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
      .where(and(eq(clients.active, true), inArray(contentItems.status, statuses), ...where))).map((r) => r.id))
    return ids.size ? (await queue(statuses)).filter((r) => ids.has(r.id)) : []
  }

  // ── QA steps they own (QA: Sign off and one of the step's people), deliverables and strategies / monthly reports
  const seesQa = can(me, 'qa'), signs = can(me, 'qa', 'signoff')
  const inQa = seesQa ? await queue(['peer_qa', 'internal_qa', 'final_qa']) : []
  const qaWriters = await writersOf(inQa.map((r) => r.id), fl)
  const myQa = !signs ? [] : inQa.filter((r) => { const f = flowOf(fl, r), st = f && stepOf(f, r.status); return !!st && ownsStep(me, st, qaWriters.get(r.id) ?? null) })
  const myDocs = signs ? (await docsAt(['peer_qa', 'internal_qa', 'final_qa'])).filter((d) => {
    if (!can(me, d.subject === 'strategy' ? 'strategy' : 'reports')) return false
    const f = flowOf(fl, d), st = f && stepOf(f, d.status)
    return !!st && ownsStep(me, st, d.submittedBy)
  }) : []

  // ── keywords to review this month and next, and flagged ones from any month (Content calendar: Sign off)
  const approves = can(me, 'calendar', 'signoff')
  const review = approves ? await pick(['planned'], inArray(contentItems.kind, WRITER_KINDS),
    or(and(inArray(contentItems.period, [now, addMonths(now, 1)]), or(isNull(contentItems.content), eq(contentItems.content, ''))), eq(contentItems.aiStatus, 'flagged'))) : []
  const extra = new Map(review.length ? (await db.select({ id: contentItems.id, aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, intent: contentItems.intent }).from(contentItems)
    .where(inArray(contentItems.id, review.map((r) => r.id)))).map((r) => [r.id, r]) : [])

  // clients short of keywords next month, by type (GBP posts included), for the planning tile
  const nextM = addMonths(now, 1)
  const planClients = approves ? (await seoClients()).clients : []
  const nextCounts = planClients.length ? await db.select({ clientId: contentItems.clientId, kind: contentItems.kind, n: count() }).from(contentItems)
    .where(and(inArray(contentItems.clientId, planClients.map((c) => c.id)), eq(contentItems.period, nextM))).groupBy(contentItems.clientId, contentItems.kind) : []
  const gaps = planClients.map((c) => ({
    slug: c.slug, name: c.name, logoUrl: c.logoUrl, website: c.website,
    short: typesFor(c, 'seo').map((t) => ({ ...t, n: nextCounts.find((x) => x.clientId === c.id && x.kind === t.kind)?.n ?? 0 })).filter((t) => t.target && t.n < t.target),
  })).filter((g) => g.short.length)

  const admin = isSuperAdmin(me)
  const openTasks = admin ? (await db.select({ n: count() }).from(tasks).where(and(eq(tasks.assigneeId, me.id), ne(tasks.status, 'done'))))[0]?.n ?? 0 : 0
  const nQa = myQa.length + myDocs.length
  const total = fixes.length + drafts.length + nQa + review.length

  // the count tiles: one per part the person can use, most urgent first; each opens its list below
  const tiles: [string, string, number, string?][] = [
    ...(writes ? [['fixes', 'Fixes needed', fixes.length, 'text-red'], ['drafts', 'Your drafts', drafts.length]] as [string, string, number, string?][] : []),
    ...(seesQa ? [signs ? ['qa', 'QA for you', nQa] : ['qa', 'In QA', inQa.length]] as [string, string, number][] : []),
    ...(approves ? [['review', 'Keywords to sign off', review.length]] as [string, string, number][] : []),
    ...(admin ? [['tasks', 'Your open tasks', openTasks]] as [string, string, number][] : []),
  ]

  // what each tile opens below it: every deliverable, a box per month, grouped by client (like the QA page)
  const draftIds = new Set(drafts.map((r) => r.id))
  const draftRows = drafts.length ? (await queue(['drafting'])).filter((r) => draftIds.has(r.id)).map((r) => { const d = drafts.find((x) => x.id === r.id)!, need = needs(d); return { ...r, note: need.length ? `Needs ${need.join(', ')}` : 'Ready to send to QA1' } }) : []
  const panels: Record<string, React.ReactNode> = {
    fixes: fixes.length ? <><Hint>Work you wrote that QA or the client sent back. Open one to fix it.</Hint><ByMonth rows={fixes.map((r) => ({ ...r, note: sentBack.get(r.id) ? `Sent back by ${sentBack.get(r.id)}` : null }))} showStage run="" /></> : null,
    drafts: draftRows.length ? <><Hint>Started and not sent to QA1 yet.</Hint><ByMonth rows={draftRows} showStage run="" /></> : null,
    qa: <QaQueue me={me} sp={sp} />,
    review: approves ? <>
      <Hint action={<span className="flex gap-2"><Link href="/seo?view=planning" className="btn btn-sm">Planning →</Link><Link href="/seo/plan/strategy" className="btn btn-sm btn-ghost">Strategy checklist</Link></span>}>
        Keywords come from the approved strategy as Planned. Tick the ones to write and send them to Ready to write: they go to the AI queue on Automations.
      </Hint>
      {gaps.length > 0 && <>
        <h3 className="mb-1 text-[22px]">Still to plan <span className="pill">{gaps.length}</span></h3>
        <p className="sm mb-3">Clients short of keywords in {monthLabel(addMonths(now, 1))}: add them from the strategy on the plan.</p>
        <div className="panel mb-8 divide-y divide-line p-0">{gaps.map((g) => (
          <div key={g.slug} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <ClientLogo client={{ name: g.name, logoUrl: g.logoUrl, website: g.website }} size={28} /><b>{g.name}</b>
            <span className="flex flex-wrap gap-1.5">{g.short.map((t) => <span key={t.kind} className="pill">{t.label} {t.n}/{t.target}</span>)}</span>
            <Link href={`/seo/plan?c=${g.slug}&t=${g.short[0].kind}&m=${addMonths(now, 1).slice(0, 7)}`} className="btn btn-sm ml-auto">Plan →</Link>
          </div>
        ))}</div>
      </>}
      <h3 className="mb-1 text-[22px]">To sign off <span className="pill">{review.length}</span></h3>
      <p className="sm mb-3">This month and next, plus any the AI flagged. Blogs need their search intent before they can go.</p>
      {review.length ? <div className="grid gap-4">{[...new Map(review.map((r) => [r.clientId, r])).values()].map((c) => {
        const rows = review.filter((r) => r.clientId === c.clientId).sort((a, b) => (a.period ?? '').localeCompare(b.period ?? '') || a.kind.localeCompare(b.kind))
        const form = `send-${c.clientId}`
        return (
          <section key={c.clientId} className="panel p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <ClientLogo client={{ name: c.clientName, logoUrl: c.logoUrl, website: c.website }} size={28} />
              <b className="font-display text-[22px] font-normal">{c.clientName}</b><span className="pill">{rows.length}</span>
              <Link href={`/seo/plan?c=${c.clientSlug}`} className="sm ml-auto text-orange-soft">Open the plan →</Link>
              <form id={form} action={approveIds.bind(null, c.clientId, '/seo/work?show=review')}><button className="btn btn-primary btn-sm">Send ticked to Ready to write</button></form>
            </div>
            <div className="overflow-x-auto p-1.5"><table className="table">
              <thead><tr><th className="w-8" /><th>Keyword</th><th>Type</th><th>Month</th><th>Intent</th></tr></thead>
              <tbody>{rows.map((r) => { const x = extra.get(r.id), flagged = x?.aiStatus === 'flagged', needsIntent = hasIntent(r.kind) && !x?.intent
                return (
                  <tr key={r.id}>
                    <td>{!flagged && <input type="checkbox" form={form} name="ids" value={r.id} aria-label={`Ready to write: ${itemName(r)}`} />}</td>
                    <td className="max-w-md"><Link href={itemHref(r)} className="font-semibold no-underline hover:underline">{itemName(r)}</Link>
                      {flagged && <p className="mt-1 mb-0 line-clamp-3 text-xs text-amber">Flagged by the AI{x?.aiNote ? `: ${x.aiNote}` : ''} Retry it on Automations, or change the keyword.</p>}</td>
                    <td className="sm whitespace-nowrap">{cap(typeOne({ contentTypes: r.contentTypes }, r.kind))}</td>
                    <td className="sm whitespace-nowrap">{monthLabel(r.period)}</td>
                    <td>{hasIntent(r.kind) ? <IntentSelect id={r.id} value={x?.intent ?? null} label={itemName(r)} /> : <span className="sm">—</span>}{needsIntent && !flagged && <span className="sr-only">Needs a search intent</span>}</td>
                  </tr>
                ) })}</tbody>
            </table></div>
          </section>
        ) })}</div> : <div className="panel text-center text-muted">Nothing waiting for sign-off this month or next.</div>}
    </> : null,
    tasks: admin ? <>
      <Hint action={<span className="flex gap-2"><Link href="/seo/tasks?new=1" className="btn btn-sm">+ New task</Link><Link href="/seo/tasks" className="btn btn-sm btn-ghost">Task board →</Link></span>}>Only super admins see this.</Hint>
      <MyTasks meId={me.id} />
    </> : null,
  }
  // the open tile: the one asked for, else the first with something in it (tasks last)
  const open = tiles.find(([id]) => id === sp.show)?.[0] ?? tiles.find(([id, , n]) => n && id !== 'tasks')?.[0] ?? (admin ? 'tasks' : tiles[0]?.[0])
  const current = tiles.find(([id]) => id === open)

  return (
    <>
      <PageHead title="My work"><span className="sm">{total ? `${total} waiting on you` : 'Nothing waiting on you'}</span></PageHead>
      {tiles.length > 0 && (
        <nav aria-label="What’s waiting" className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
          {tiles.map(([id, label, n, tone]) => (
            <Link key={id} href={`/seo/work?show=${id}`} scroll={false} aria-current={id === open ? 'page' : undefined}
              className={`stat ${id === open ? 'ring-2 ring-orange' : n ? '' : 'opacity-50'}`}><span>{label}</span><b className={n ? tone ?? '' : ''}>{n}</b></Link>
          ))}
        </nav>
      )}
      {current && (
        <section aria-label={current[1]}>
          <h2 className="mb-3 text-[26px]">{current[1]} <span className={`pill ${current[3] === 'text-red' && current[2] ? 'pill-red' : ''}`}>{current[2]}</span></h2>
          {panels[current[0]] ?? <div className="panel text-center text-muted">Nothing here right now.</div>}
        </section>
      )}
      {!tiles.length && <div className="panel text-center text-muted">Nothing is waiting on you right now.</div>}
    </>
  )
}

// the line under the open tile's title, with its page's button
function Hint({ action, children }: { action?: React.ReactNode; children: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="sm m-0">{children}</p>{action}</div>
}
