import Link from 'next/link'
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentImages, contentItems, itemEvents, statusLog, users } from '@/db/schema'
import { SEO_KINDS } from '@/lib/format'
import { FIXES, STATUSES, STATUS_PILL, cap, hasIntent, intentLabel, itemHref, monthLabel, personName, statusLabel, thisMonth, toPeriod, typeOne } from '@/lib/seo'
import { missingForQa } from '@/lib/firstDraft'
import { requirePage } from '@/lib/perm'
import { PageHead } from '@/components/PageHead'
import { MonthStep, StatusPill } from '@/components/seo'
import { CopyText } from '@/components/CopyText'
import { writerOn } from '@/lib/writerEnv'
import { writingPrompt } from '@/lib/writingPrompt'
import { hiddenIds, notHidden } from '@/lib/hidden'

// Content writing: the month's keywords that are Ready to write (sent from the Plan page; the connector's queue too). While
// the Claude API writer is on (AI_WRITER=on) those are its own (src/lib/aiWriter.ts) and only the ones it couldn't write
// are here. For writing one by hand: the prompt the team pastes into Claude (writingPrompt, src/lib/writingPrompt.ts, shared
// with the connector), which writes the full piece; Claude saves it through the connector (save_draft), which moves it to
// Writing, picks library photos by their tags and sends it to QA1. Below: drafts at Writing still to send to QA1 (no
// matching photo, or something missing), and work sent back with fixes needed (any month), with who sent it back.
const KINDS = SEO_KINDS.filter((k) => k !== 'gbp')

type Row = {
  id: string; kind: string; status: string; keyword: string | null; title: string | null; intent: string | null; aiStatus: string | null; aiNote: string | null; aiForce: boolean
  client: string; slug: string; website: string | null; contentTypes: (typeof clients.$inferSelect)['contentTypes']; size: number
  body: string | null; content: null; h1: string | null; metaTitle: string | null; metaDescription: string | null; urlSlug: string | null
}

// blogs planned without a search intent
const noIntent = (rows: Row[]) => rows.filter((r) => hasIntent(r.kind) && !r.intent).length

export async function WritingView({ sp }: { sp: { m?: string; c?: string; i?: string; v?: string } }) {
  await requirePage('writing')
  const m = toPeriod(sp.m) ?? thisMonth()
  const cols = {
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, intent: contentItems.intent,
    aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, aiForce: contentItems.aiForce, client: clients.name, slug: clients.slug, website: clients.website, contentTypes: clients.contentTypes,
    size: sql<number>`length(coalesce(${contentItems.content}, ''))`.mapWith(Number), content: sql<null>`null`,
    body: contentItems.body, h1: contentItems.h1, metaTitle: contentItems.metaTitle, metaDescription: contentItems.metaDescription, urlSlug: contentItems.urlSlug,
  }
  const rows: Row[] = await db.select(cols).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()), eq(contentItems.period, m), inArray(contentItems.kind, KINDS), inArray(contentItems.status, ['ready', 'drafting'])))
    .orderBy(clients.name, contentItems.kind, contentItems.keyword)
  // sent back by QA or the client, in any month: these come first
  const fixes: Row[] = await db.select(cols).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()), inArray(contentItems.kind, KINDS), inArray(contentItems.status, FIXES)))
    .orderBy(contentItems.updatedAt)

  // drafts at Writing with an article: what's still missing before QA1 (a photo, the H1, metas…), and who wrote the last change
  const drafts = rows.filter((r) => r.status === 'drafting' && r.size > 0)
  const ids = drafts.map((r) => r.id)
  const photos = new Map((ids.length ? await db.select({ itemId: contentImages.itemId, n: count() }).from(contentImages).where(inArray(contentImages.itemId, ids)).groupBy(contentImages.itemId) : []).map((x) => [x.itemId, x.n]))
  const lastEdit = ids.length ? await db.select({ itemId: itemEvents.itemId, via: itemEvents.via, at: itemEvents.createdAt }).from(itemEvents)
    .where(and(inArray(itemEvents.itemId, ids), eq(itemEvents.type, 'edited'), sql`'Article' = any(${itemEvents.fields})`))
    .orderBy(desc(itemEvents.createdAt)) : []
  const via = new Map<string, string | null>()
  for (const e of lastEdit) if (!via.has(e.itemId)) via.set(e.itemId, e.via)
  const missing = new Map(drafts.map((r) => [r.id, [...(photos.get(r.id) ? [] : ['a photo']), ...missingForQa({ ...r, content: r.size ? 'x' : '' })]]))
  // who sent each fix back, and when
  const sentBack = new Map<string, { who: string; at: Date }>()
  if (fixes.length) {
    const log = await db.select({ itemId: statusLog.itemId, at: statusLog.createdAt, name: users.name, email: users.email }).from(statusLog)
      .leftJoin(users, eq(users.id, statusLog.byUser))
      .where(and(inArray(statusLog.itemId, fixes.map((r) => r.id)), inArray(statusLog.toStatus, FIXES), eq(statusLog.undone, false))).orderBy(desc(statusLog.createdAt))
    for (const e of log) if (!sentBack.has(e.itemId)) sentBack.set(e.itemId, { who: e.email ? personName({ name: e.name, email: e.email }) : '', at: e.at })
  }

  // Ready to write. While the Claude API writer is on, those are its own unless it couldn't write them.
  const api = writerOn()
  const ready = rows.filter((r) => r.status === 'ready' && r.size === 0 && (r.keyword || r.title))
  const withClaude = api ? ready.filter((r) => r.aiStatus !== 'failed') : []
  const toWrite = ready.filter((r) => !withClaude.includes(r))
  const toCheck = drafts
  const mq: Record<string, string> = m !== thisMonth() ? { m: m.slice(0, 7) } : {}
  const q = (x: Record<string, string>) => { const p = new URLSearchParams({ ...mq, ...x }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `/seo/writing${p.size ? `?${p}` : ''}` }
  const list = [...new Map([...toWrite, ...toCheck, ...withClaude].map((r) => [r.slug, r.client])).entries()].map(([slug, client]) => ({
    slug, client, write: toWrite.filter((r) => r.slug === slug), check: toCheck.filter((r) => r.slug === slug), claude: withClaude.filter((r) => r.slug === slug),
  }))

  // a writing session: one client, one keyword at a time (like a QA session)
  const session = sp.c ? list.find((x) => x.slug === sp.c) : undefined
  if (sp.c) {
    const items = session?.write ?? [], at = Math.max(0, items.findIndex((r) => r.id === sp.i)), i = items[at]
    const prev = items[at - 1], next = items[at + 1] ?? (at > 0 ? items[0] : undefined)
    const nextClient = list.find((x) => x.slug !== sp.c && x.write.length)
    const here = (id?: string) => q({ c: sp.c!, i: id ?? '' })
    const p = i && writingPrompt(i).prompt  // the same text the connector gives as writing_prompt
    return (
      <>
        <PageHead title={`${session?.client ?? 'Content writing'} - Content writing`}><MonthStep month={m} href={(x) => q({ c: sp.c!, ...(x === thisMonth() ? { m: '' } : { m: x.slice(0, 7) }) })} /></PageHead>
        <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 border-orange py-3">
          <div><b>Writing session</b> <span className="sm">· {i ? `${at + 1} of ${items.length} keywords to write in ${monthLabel(m)}` : `Nothing left to write in ${monthLabel(m)}`}</span></div>
          <div className="flex gap-2">
            {prev && <Link href={here(prev.id)} className="btn btn-sm">← Previous</Link>}
            {next && next.id !== i?.id && <Link href={here(next.id)} className="btn btn-sm">Next →</Link>}
            <Link href={q({})} className="btn btn-sm btn-ghost">Exit</Link>
          </div>
        </div>
        {session && session.check.length > 0 && <Check rows={session.check} via={via} missing={missing} />}
        {i && p ? (
          <section className="panel grid gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="m-0 text-[28px]">{i.keyword || i.title}</h2>
              <span className="sm">{cap(typeOne(i, i.kind))}</span><StatusPill status={i.status} kind={i.kind} />
              <Link href={itemHref(i)} className="sm ml-auto text-orange-soft">Open the page →</Link>
            </div>
            {(i.aiStatus === 'failed' || i.aiForce) && i.aiNote && (
              <div className={`rounded-lg border border-line p-3 text-[13px] ${i.aiForce ? 'text-amber' : 'text-red'}`}>
                <b>{i.aiForce ? 'Claude flagged this one before; the team chose Write anyway, with an angle that doesn’t compete:' : 'The Claude API writer couldn’t write this one:'}</b>
                <span className="block whitespace-pre-line">{i.aiNote}</span>
                {!i.aiForce && <span className="sm block">Write it by hand below, or retry it from the client’s page (its type tab).</span>}
              </div>
            )}
            {hasIntent(i.kind) && (i.intent
              ? <span className="sm">Intent: {intentLabel(i.intent)} <span className="text-muted">· chosen with the client when it was planned</span></span>
              : <span className="text-[13px] text-amber">No search intent was chosen when this was planned. Agree it with the client and set it on <Link href={itemHref(i)} className="text-orange-soft">the deliverable</Link> before copying the prompt.</span>)}
            {([['The prompt', 'Paste it in Claude, in the client’s project. Claude writes the full piece and saves it, the hub adds photos and sends it to QA1.', p]] as const).map(([label, hint, text]) => (
              <div key={label} className="grid gap-2">
                <div className="flex items-center justify-between gap-3"><div><b className="text-sm">{label}</b> <span className="sm">· {hint}</span></div><CopyText text={text} label="Copy prompt" /></div>
                <pre className="m-0 whitespace-pre-wrap rounded-lg border border-line bg-[#141414] p-3 font-sans text-[13px] text-ink">{text}</pre>
              </div>
            ))}
            <p className="sm m-0">Once Claude has saved it, it moves to Writing, and the hub adds photos from the library whose tags match and sends it to QA1. If no photo matches, it stays at Writing under “Drafts to send to QA1”: add one and send it on.</p>
          </section>
        ) : (
          <div className="panel grid justify-items-center gap-3 py-10 text-center">
            <p className="m-0 text-muted">{session?.client ?? 'This client'} has no keywords left to write in {monthLabel(m)}.</p>
            {nextClient ? <Link href={q({ c: nextClient.slug })} className="btn btn-primary">▶ Next client: {nextClient.client} ({nextClient.write.length})</Link> : <Link href={q({})} className="btn">Back to Content writing</Link>}
          </div>
        )}
      </>
    )
  }

  // Auto / Manual: Auto shows each client's whole month of content and where each piece is, for when Claude writes from
  // the queue on its own; Manual is writing them one by one with the prompt
  const auto = sp.v === 'auto'
  const modes = (
    <nav className="chips" aria-label="Mode">
      <Link href={q({})} aria-current={!auto ? 'page' : undefined}>Manual</Link>
      <Link href={q({ v: 'auto' })} aria-current={auto ? 'page' : undefined}>Auto</Link>
    </nav>
  )
  const head = <PageHead title="Content writing"><span className="flex flex-wrap items-center gap-3">{modes}<MonthStep month={m} href={(x) => q({ ...(auto ? { v: 'auto' } : {}), ...(x === thisMonth() ? {} : { m: x.slice(0, 7) }) })} /></span></PageHead>

  if (auto) {
    const items = await db.select({
      id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, intent: contentItems.intent,
      aiStatus: contentItems.aiStatus, client: clients.name, slug: clients.slug, contentTypes: clients.contentTypes,
    }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
      .where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()), eq(contentItems.period, m), inArray(contentItems.kind, KINDS)))
      .orderBy(clients.name, contentItems.kind, contentItems.keyword)
    const byClient = [...new Map(items.map((r) => [r.slug, r.client])).entries()].map(([slug, client]) => ({ slug, client, rows: items.filter((r) => r.slug === slug) }))
    const writing = (r: (typeof items)[number]) => r.status === 'ready' ? (r.aiStatus === 'writing' ? <span className="pill pill-orange">Claude is writing it</span> : r.aiStatus === 'failed' ? <span className="pill pill-red">Claude couldn’t write it</span> : <span className="sm">Waiting to be written</span>)
      : r.status === 'planned' ? (r.aiStatus === 'flagged' ? <span className="pill pill-amber">Flagged by Claude</span> : <span className="sm">To review</span>)
      : r.aiStatus === 'written' ? <span className="sm">Written by Claude</span> : <span className="sm">—</span>
    return (
      <>
        {head}
        {byClient.length === 0
          ? <div className="panel text-center text-muted">Nothing planned for {monthLabel(m)} yet.</div>
          : <div className="grid gap-3">{byClient.map((x) => {
            // where the client's month stands: planning (to review, flagged), then each status that has work in it
            const tally: [string, string, number][] = [
              ['To review', '', x.rows.filter((r) => r.status === 'planned' && r.aiStatus !== 'flagged').length],
              ['Flagged', 'pill-amber', x.rows.filter((r) => r.status === 'planned' && r.aiStatus === 'flagged').length],
              ...STATUSES.filter((st) => st !== 'planned').map((st): [string, string, number] => [statusLabel(st), STATUS_PILL[st] ?? '', x.rows.filter((r) => r.status === st || (st === 'published' && r.status === 'optimized')).length]),
            ]
            return (
              <details key={x.slug} className="panel p-0">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-5 py-3">
                  <b className="font-display text-[20px] font-normal">{x.client}</b>
                  <span className="pill">{x.rows.length}</span>
                  <span className="ml-auto flex flex-wrap justify-end gap-1.5">
                    {tally.filter(([, , n]) => n > 0).map(([label, cls, n]) => <span key={label} className={`pill ${cls}`}>{label} · {n}</span>)}
                  </span>
                </summary>
                <div className="overflow-x-auto border-t border-line p-1.5"><table className="table text-[13px]">
                  <thead><tr><th>Content</th><th>Type</th><th>Intent</th><th>Status</th><th>Writing</th></tr></thead>
                  <tbody>{x.rows.map((r) => (
                    <tr key={r.id}>
                      <td><Link href={itemHref({ ...r })} className="font-semibold">{r.keyword || r.title}</Link></td>
                      <td className="sm">{cap(typeOne(r, r.kind))}</td>
                      <td className="sm">{hasIntent(r.kind) ? (intentLabel(r.intent) ?? <span className="text-amber">Needs one</span>) : '—'}</td>
                      <td><StatusPill status={r.status} kind={r.kind} /></td>
                      <td>{writing(r)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </details>
            )
          })}</div>}
      </>
    )
  }

  return (
    <>
      {head}
      {fixes.length > 0 && <Fixes rows={fixes} sentBack={sentBack} />}
      {list.length === 0
        ? <div className="panel text-center text-muted">Nothing Ready to write for {monthLabel(m)}. Send keywords to Ready to write from each client’s page, under the type’s months.</div>
        : <div className="panel overflow-x-auto p-0"><table className="table">
          <thead><tr><th>Client</th><th>Ready to write</th>{api && <th>Claude is writing</th>}<th>Drafts to send to QA1</th><th /></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.slug}>
              <td className="font-semibold">{x.client}</td>
              <td>{x.write.length ? <span className="pill">{x.write.length}</span> : <span className="sm">—</span>}<span className="sm ml-2">{noIntent(x.write) ? `${noIntent(x.write)} blog${noIntent(x.write) > 1 ? 's' : ''} without intent` : ''}</span></td>
              {api && <td>{x.claude.length ? <span className="pill pill-blue">{x.claude.length}</span> : <span className="sm">—</span>}</td>}
              <td>{x.check.length ? <span className="pill pill-orange">{x.check.length}</span> : <span className="sm">—</span>}</td>
              <td className="text-right"><Link href={q({ c: x.slug })} className={`btn btn-sm ${x.write.length ? 'btn-primary' : ''}`}>{x.write.length ? `▶ Start (${x.write.length})` : 'Open'}</Link></td>
            </tr>
          ))}</tbody>
        </table></div>}
      {toCheck.length > 0 && <div className="mt-8"><Check rows={toCheck} via={via} missing={missing} all /></div>}
    </>
  )
}

// drafts at Writing that haven't gone to QA1 yet: check them, add what's missing (a photo first) and send them on
function Check({ rows, via, missing, all }: { rows: Row[]; via: Map<string, string | null>; missing: Map<string, string[]>; all?: boolean }) {
  return (
    <section className="mb-6">
      <h2 className="mb-3 text-[22px]">Drafts to send to QA1 <span className="pill">{rows.length}</span></h2>
      <div className="panel divide-y divide-line p-0">
        {rows.map((i) => { const need = missing.get(i.id) ?? []
          return (
            <div key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <b>{i.keyword || i.title}</b><span className="sm">{all ? `${i.client} · ` : ''}{cap(typeOne(i, i.kind))}{via.get(i.id) ? ` · written with ${via.get(i.id)}` : ''}</span>
              {need.length ? <span className="text-[13px] text-amber">Needs {need.join(', ')}</span> : <span className="sm">Ready to send</span>}
              <Link href={itemHref(i)} className="btn btn-sm ml-auto">{need.length ? 'Finish it →' : 'Send it →'}</Link>
            </div>
          ) })}
      </div>
    </section>
  )
}

// sent back by QA or the client: who sent it, and the fix is on the page (their note is in the History and review)
function Fixes({ rows, sentBack }: { rows: Row[]; sentBack: Map<string, { who: string; at: Date }> }) {
  return (
    <section className="mb-6">
      <h2 className="mb-3 text-[22px]">Fixes needed <span className="pill pill-red">{rows.length}</span></h2>
      <div className="panel divide-y divide-line p-0">
        {rows.map((i) => { const b = sentBack.get(i.id)
          return (
            <div key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <b>{i.keyword || i.title}</b><span className="sm">{i.client} · {cap(typeOne(i, i.kind))}</span>
              <StatusPill status={i.status} kind={i.kind} />
              {b?.who && <span className="sm">sent back by {b.who}</span>}
              <Link href={itemHref(i)} className="btn btn-sm ml-auto">Fix it →</Link>
            </div>
          ) })}
      </div>
    </section>
  )
}
