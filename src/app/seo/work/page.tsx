import Link from 'next/link'
import { and, count, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentImages, contentItems, statusLog } from '@/db/schema'
import { requireAgency, can, itemRights } from '@/lib/perm'
import { queue, team } from '@/lib/seoData'
import { flows, writersOf } from '@/lib/workflow'
import { flowOf, stepOf, ownsStep } from '@/lib/flow'
import { docsAt } from '@/lib/docflow'
import { missingForQa } from '@/lib/firstDraft'
import { WRITER_KINDS } from '@/lib/aiWriter'
import { writerOn } from '@/lib/writerEnv'
import { FIXES, KIND_PATH, QA_STAGES, addMonths, cap, itemHref, itemName, monthLabel, personName, statusLabel, thisMonth, torontoDay, typeOne } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { StatusPill } from '@/components/seo'
import { KIND_LABEL } from '@/lib/format'

// My work: everything waiting on the signed-in person, across clients, each part shown only with the page access it needs:
// fixes on work they wrote, their drafts still at Writing, keywords Ready to write, QA steps they own (deliverables,
// strategies, monthly reports), keywords to review or flagged (Content calendar: Sign off) and publishing to do.
export default async function MyWork() {
  const me = await requireAgency()
  const fl = await flows()
  const people = await team()
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || 'Someone'
  const now = thisMonth(), today = torontoDay()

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

  // ── Ready to write, per client and month (not the ones the Claude API writer has while it's on)
  const api = writerOn()
  const ready = can(me, 'writing') ? await db.select({ slug: clients.slug, client: clients.name, period: contentItems.period, n: count() })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.status, 'ready'), inArray(contentItems.kind, WRITER_KINDS), lte(contentItems.period, addMonths(now, 1)),
      ...(api ? [eq(contentItems.aiStatus, 'failed')] : [])))
    .groupBy(clients.slug, clients.name, contentItems.period).orderBy(contentItems.period, clients.name) : []

  // ── QA steps they own (QA: Sign off and one of the step's people), deliverables and strategies / monthly reports
  const signs = can(me, 'qa', 'signoff')
  const inQa = signs ? await queue(['peer_qa', 'internal_qa', 'final_qa']) : []
  const qaWriters = await writersOf(inQa.map((r) => r.id), fl)
  const myQa = inQa.filter((r) => { const f = flowOf(fl, r), st = f && stepOf(f, r.status); return !!st && ownsStep(me, st, qaWriters.get(r.id) ?? null) })
  const myDocs = signs ? (await docsAt(['peer_qa', 'internal_qa', 'final_qa'])).filter((d) => {
    if (!can(me, d.subject === 'strategy' ? 'strategy' : 'reports')) return false
    const f = flowOf(fl, d), st = f && stepOf(f, d.status)
    return !!st && ownsStep(me, st, d.submittedBy)
  }) : []

  // ── keywords to review and flagged ones (Content calendar: Sign off), this month and next
  const approves = can(me, 'calendar', 'signoff')
  const plan = approves ? await db.select({ period: contentItems.period, slug: clients.slug, client: clients.name, kind: contentItems.kind, flagged: sql<boolean>`${contentItems.aiStatus} = 'flagged'`.mapWith(Boolean), n: count() })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.status, 'planned'), inArray(contentItems.kind, WRITER_KINDS), inArray(contentItems.period, [now, addMonths(now, 1)]),
      or(isNull(contentItems.content), eq(contentItems.content, ''))))
    .groupBy(contentItems.period, clients.slug, clients.name, contentItems.kind, sql`${contentItems.aiStatus} = 'flagged'`).orderBy(clients.name) : []
  const flagged = approves ? await db.select({ id: contentItems.id, kind: contentItems.kind, keyword: contentItems.keyword, title: contentItems.title, aiNote: contentItems.aiNote, client: clients.name, slug: clients.slug, period: contentItems.period })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.status, 'planned'), eq(contentItems.aiStatus, 'flagged'), inArray(contentItems.kind, WRITER_KINDS)))
    .orderBy(contentItems.period).limit(50) : []

  // ── publishing (Publishing: Edit): approved with no date, dated and due, scheduled past their date with no live URL
  const publishes = can(me, 'publishing', 'edit')
  const pub = publishes ? await queue(['approved', 'scheduled']) : []
  const noDate = pub.filter((r) => r.status === 'approved' && !r.publishDate)
  const due = pub.filter((r) => r.status === 'approved' && r.publishDate && r.publishDate <= today)
  const late = pub.filter((r) => r.status === 'scheduled' && r.publishDate && r.publishDate < today && r.kind !== 'gbp' && !r.liveUrl)

  const total = fixes.length + drafts.length + ready.reduce((n, r) => n + r.n, 0) + myQa.length + myDocs.length + plan.reduce((n, r) => n + r.n, 0) + noDate.length + due.length + late.length
  const mq = (p: string | null) => (p && p !== now ? `m=${p.slice(0, 7)}` : '')
  const qaCount = (status: string) => myQa.filter((r) => r.status === status).length + myDocs.filter((d) => d.status === status).length

  return (
    <>
      <PageHead title="My work"><span className="sm">{total ? `${total} waiting on you` : 'Nothing waiting on you'}</span></PageHead>
      {total === 0 && <div className="panel text-center text-muted">Nothing is waiting on you right now.</div>}
      <div className="grid gap-6">
        {fixes.length > 0 && (
          <Section title="Fixes needed" n={fixes.length} tone="pill-red" hint="Work you wrote that QA or the client sent back">
            {fixes.map((r) => (
              <Row key={r.id} href={itemHref(r)} name={itemName(r)} meta={`${r.clientName} · ${cap(typeOne(r, r.kind))}`} action="Fix it →">
                <StatusPill status={r.status} kind={r.kind} />{sentBack.get(r.id) && <span className="sm">sent back by {sentBack.get(r.id)}</span>}
              </Row>
            ))}
          </Section>
        )}
        {drafts.length > 0 && (
          <Section title="Your drafts at Writing" n={drafts.length} hint="Started and not sent to QA1 yet">
            {drafts.map((r) => { const need = needs(r)
              return (
                <Row key={r.id} href={itemHref(r)} name={itemName(r)} meta={`${r.clientName} · ${cap(typeOne(r, r.kind))} · ${monthLabel(r.period)}`} action={need.length ? 'Finish it →' : 'Send it →'}>
                  {need.length ? <span className="text-[13px] text-amber">Needs {need.join(', ')}</span> : <span className="sm">Ready to send to QA1</span>}
                </Row>
              ) })}
          </Section>
        )}
        {ready.length > 0 && (
          <Section title="Ready to write" n={ready.reduce((n, r) => n + r.n, 0)} hint={api ? 'Ones the Claude API writer couldn’t write' : 'Sent from the Plan page'}>
            {ready.map((r) => (
              <Row key={`${r.slug}-${r.period}`} href={`/seo/writing?${new URLSearchParams([['c', r.slug], ...(mq(r.period) ? [['m', r.period!.slice(0, 7)]] : [])])}`} name={r.client} meta={monthLabel(r.period)} action={`▶ Write (${r.n})`} />
            ))}
          </Section>
        )}
        {(myQa.length > 0 || myDocs.length > 0) && (
          <Section title="QA for you" n={myQa.length + myDocs.length} hint="Steps you check">
            {QA_STAGES.filter(([, , s]) => qaCount(s)).map(([k, label, s]) => (
              <Row key={k} href={`/seo/qa?stage=${k}`} name={label} meta={`${myQa.filter((r) => r.status === s).length} deliverables${myDocs.some((d) => d.status === s) ? `, ${myDocs.filter((d) => d.status === s).map((d) => `${d.clientName} ${d.name.toLowerCase()}`).join(', ')}` : ''}`} action={`▶ Start (${qaCount(s)})`} />
            ))}
          </Section>
        )}
        {plan.length > 0 && (
          <Section title="Keywords to review" n={plan.reduce((n, r) => n + r.n, 0)} hint="Planned keywords waiting for Ready to write">
            {[...new Set(plan.map((r) => `${r.slug} ${r.kind}`))].map((key) => {
              const mine = plan.filter((r) => `${r.slug} ${r.kind}` === key), [first] = mine
              const by = (p: string) => mine.filter((r) => r.period === p && !r.flagged).reduce((n, r) => n + r.n, 0), fl = mine.filter((r) => r.flagged).reduce((n, r) => n + r.n, 0)
              const meta = [[now, by(now)], [addMonths(now, 1), by(addMonths(now, 1))]].filter(([, n]) => n).map(([p, n]) => `${n} in ${monthLabel(p as string)}`).concat(fl ? [`${fl} flagged by Claude`] : []).join(', ')
              return <Row key={key} href={`/seo/clients/${first.slug}/${KIND_PATH[first.kind]}`} name={`${first.client} · ${KIND_LABEL[first.kind] ?? first.kind}`} meta={meta} action="Open →" />
            })}
          </Section>
        )}
        {flagged.length > 0 && (
          <Section title="Flagged by Claude" n={flagged.length} tone="pill-amber" hint="Back at Planned with Claude’s reason: change the keyword, or choose Write anyway">
            {flagged.map((r) => (
              <Row key={r.id} href={`/seo/clients/${r.slug}/${KIND_PATH[r.kind]}`} name={r.keyword || r.title || 'Untitled'} meta={`${r.client} · ${monthLabel(r.period)}`} action="Open →">
                {r.aiNote && <span className="sm line-clamp-2 max-w-xl">{r.aiNote}</span>}
              </Row>
            ))}
          </Section>
        )}
        {noDate.length + due.length + late.length > 0 && (
          <Section title="Publishing" n={noDate.length + due.length + late.length} hint="Approved work to date, schedule or confirm live">
            {noDate.length > 0 && <Row href="/seo/publishing" name="Needs a publish date" meta={`${noDate.length} approved`} action="Open →" />}
            {due.length > 0 && <Row href="/seo/publishing" name="Dated and due" meta={`${due.length} approved with a date that’s come: schedule or publish them`} action="Open →" />}
            {late.map((r) => <Row key={r.id} href={itemHref(r)} name={itemName(r)} meta={`${r.clientName} · scheduled for ${r.publishDate}, no live URL yet`} action="Add the live URL →"><span className="pill pill-blue">{statusLabel(r.status, r.kind)}</span></Row>)}
          </Section>
        )}
      </div>
    </>
  )
}

function Section({ title, n, hint, tone, children }: { title: string; n: number; hint: string; tone?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-1 text-[22px]">{title} <span className={`pill ${tone ?? ''}`}>{n}</span></h2>
      <p className="sm mb-3">{hint}</p>
      <div className="panel divide-y divide-line p-0">{children}</div>
    </section>
  )
}

function Row({ href, name, meta, action, children }: { href: string; name: string; meta: string; action: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3">
      <b>{name}</b><span className="sm">{meta}</span>{children}
      <Link href={href} className="btn btn-sm ml-auto">{action}</Link>
    </div>
  )
}
