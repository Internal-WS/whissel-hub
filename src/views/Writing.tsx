import Link from 'next/link'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentItems, itemEvents } from '@/db/schema'
import { SEO_KINDS } from '@/lib/format'
import { STATUSES, STATUS_PILL, cap, hasIntent, intentLabel, itemHref, monthLabel, statusLabel, thisMonth, toPeriod, typeOne } from '@/lib/seo'
import { requirePage } from '@/lib/perm'
import { PageHead } from '@/components/PageHead'
import { MonthStep, StatusPill } from '@/components/seo'
import { CopyText } from '@/components/CopyText'
import { writerOn } from '@/lib/writerEnv'

// Content writing: the month's planned keywords that have no article yet. While the Claude API writer is on
// (AI_WRITER=on), approved ones are written by it (src/lib/aiWriter.ts, approved on the Plan tab) and leave this list while
// they're queued; what it flagged or couldn't write comes back here with its reason. With it off, only keywords sent for writing from the Plan page are here (they're in the connector's queue too). For writing one by hand: the prompt the team pastes into Claude
// (the writing skill, which writes the full piece); Claude saves the article through the hub's connector (save_draft), which
// picks library photos by their tags and sends it to QA1. One with no matching photo stays here at Needs image, under
// "Written by Claude", for the writer to add one and send on.
const KINDS = SEO_KINDS.filter((k) => k !== 'gbp')
const WRITING = ['planned', 'drafting', 'needs_image']

type Row = { id: string; kind: string; status: string; keyword: string | null; title: string | null; intent: string | null; aiStatus: string | null; aiNote: string | null; client: string; slug: string; website: string | null; contentTypes: (typeof clients.$inferSelect)['contentTypes']; size: number }

// blogs planned without a search intent
const noIntent = (rows: Row[]) => rows.filter((r) => hasIntent(r.kind) && !r.intent).length

function prompt(i: Row) {
  const type = cap(typeOne(i, i.kind))
  return [
    `/ai-content-creation write the full piece for this keyword:`,
    i.keyword || i.title || '',
    ...(hasIntent(i.kind) ? [`Intent: ${intentLabel(i.intent) ?? '[]'}`] : []), // blogs only, chosen when it was planned
    type,
    `Client: ${i.client}${i.website ? ` (${i.website})` : ''}`,
    '',
    'Note: check for cannibalization please. If cannibalization is detected, don’t proceed.',
    '',
    'Note: Strictly follow all the instructions in the skill before delivering a final output.',
    '',
    `When it’s done, save it to the Whissel Hub with the connector (save_draft) on deliverable ${i.id} (${i.client} · ${i.keyword || i.title}): the H1, the article, the meta title, the meta description and the URL slug, with the skill’s wrapper as team notes (add_note). The hub then adds photos from the library and sends it to QA1: tell me which photos it added, or if it went to Needs image.`,
  ].join('\n')
}

export async function WritingView({ sp }: { sp: { m?: string; c?: string; i?: string; v?: string } }) {
  await requirePage('writing')
  const m = toPeriod(sp.m) ?? thisMonth()
  const rows: Row[] = await db.select({
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, intent: contentItems.intent,
    aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, client: clients.name, slug: clients.slug, website: clients.website, contentTypes: clients.contentTypes,
    size: sql<number>`length(coalesce(${contentItems.content}, ''))`.mapWith(Number),
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.period, m), inArray(contentItems.kind, KINDS), inArray(contentItems.status, WRITING)))
    .orderBy(clients.name, contentItems.kind, contentItems.keyword)

  // drafts saved through Claude or Grok whose last article change came from the app: the writer checks them next
  const written = rows.filter((r) => r.size > 0)
  const lastEdit = written.length ? await db.select({ itemId: itemEvents.itemId, via: itemEvents.via, at: itemEvents.createdAt }).from(itemEvents)
    .where(and(inArray(itemEvents.itemId, written.map((r) => r.id)), eq(itemEvents.type, 'edited'), sql`'Article' = any(${itemEvents.fields})`))
    .orderBy(desc(itemEvents.createdAt)) : []
  const via = new Map<string, string | null>()
  for (const e of lastEdit) if (!via.has(e.itemId)) via.set(e.itemId, e.via)

  // queued for (or being written by) the Claude API writer: not for the team to write. With the writer off, they're written here.
  const api = writerOn()
  const withClaude = api ? rows.filter((r) => r.size === 0 && ['queued', 'writing'].includes(r.aiStatus ?? '')) : []
  // with the writer off, only keywords sent for writing from the Plan page (and ones Claude flagged or couldn't write)
  const sentOn = (r: Row) => api || ['queued', 'flagged', 'failed'].includes(r.aiStatus ?? '')
  const toWrite = rows.filter((r) => r.size === 0 && r.status !== 'needs_image' && (r.keyword || r.title) && !withClaude.includes(r) && sentOn(r))
  const toCheck = written.filter((r) => via.get(r.id))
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
    const p = i && prompt(i)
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
        {session && session.check.length > 0 && <Check rows={session.check} via={via} />}
        {i && p ? (
          <section className="panel grid gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="m-0 text-[28px]">{i.keyword || i.title}</h2>
              <span className="sm">{cap(typeOne(i, i.kind))}</span><StatusPill status={i.status} kind={i.kind} />
              <Link href={itemHref(i)} className="sm ml-auto text-orange-soft">Open the page →</Link>
            </div>
            {['flagged', 'failed'].includes(i.aiStatus ?? '') && i.aiNote && (
              <div className={`rounded-lg border border-line p-3 text-[13px] ${i.aiStatus === 'flagged' ? 'text-amber' : 'text-red'}`}>
                <b>{i.aiStatus === 'flagged' ? 'Claude flagged this one and didn’t write it:' : 'Claude couldn’t write this one:'}</b>
                <span className="block whitespace-pre-line">{i.aiNote}</span>
                <span className="sm block">Write it by hand below, or send it back to Claude from the client’s <Link href={`/seo/clients/${i.slug}/plan?m=${m.slice(0, 7)}`} className="text-orange-soft">Plan tab</Link>.</span>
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
            <p className="sm m-0">Once Claude has saved it, the hub adds photos from the library whose tags match and sends it to QA1. If no photo matches, it shows under “Written by Claude” at Needs image: add one and send it on.</p>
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
      .where(and(eq(clients.active, true), eq(contentItems.period, m), inArray(contentItems.kind, KINDS)))
      .orderBy(clients.name, contentItems.kind, contentItems.keyword)
    const byClient = [...new Map(items.map((r) => [r.slug, r.client])).entries()].map(([slug, client]) => ({ slug, client, rows: items.filter((r) => r.slug === slug) }))
    const writing = (r: (typeof items)[number]) => r.aiStatus === 'queued' ? <span className="pill pill-blue">Sent for writing</span>
      : r.aiStatus === 'writing' ? <span className="pill pill-orange">Claude is writing it</span>
      : r.aiStatus === 'flagged' ? <span className="pill pill-amber">Flagged by Claude</span>
      : r.aiStatus === 'failed' ? <span className="pill pill-red">Couldn’t write it</span>
      : r.aiStatus === 'written' ? <span className="sm">Written by Claude</span>
      : r.status === 'planned' ? <span className="sm">In review</span> : <span className="sm">—</span>
    return (
      <>
        {head}
        {byClient.length === 0
          ? <div className="panel text-center text-muted">Nothing planned for {monthLabel(m)} yet.</div>
          : <div className="grid gap-3">{byClient.map((x) => {
            // where the client's month stands: before writing (review, sent, Claude), then each workflow status that has work in it
            const pre = (r: (typeof items)[number]) => r.status === 'planned' ? (r.aiStatus === 'queued' ? 'sent' : r.aiStatus === 'writing' ? 'claude' : ['flagged', 'failed'].includes(r.aiStatus ?? '') ? 'stuck' : 'review') : null
            const tally: [string, string, number][] = [
              ['In review', '', x.rows.filter((r) => pre(r) === 'review').length],
              ['Sent for writing', 'pill-blue', x.rows.filter((r) => pre(r) === 'sent').length],
              ['Claude is writing', 'pill-orange', x.rows.filter((r) => pre(r) === 'claude').length],
              ['Flagged or failed', 'pill-amber', x.rows.filter((r) => pre(r) === 'stuck').length],
              ...STATUSES.filter((st) => st !== 'planned').map((st): [string, string, number] => [statusLabel(st), STATUS_PILL[st] ?? '', x.rows.filter((r) => r.status === st).length]),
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
      {list.length === 0
        ? <div className="panel text-center text-muted">No keywords waiting to be written for {monthLabel(m)}. Send them for writing from the <Link href="/seo/plan" className="text-orange-soft">Plan</Link> page.</div>
        : <div className="panel overflow-x-auto p-0"><table className="table">
          <thead><tr><th>Client</th><th>To write</th>{api && <th>Claude is writing</th>}<th>Written by Claude, to check</th><th /></tr></thead>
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
      {toCheck.length > 0 && <div className="mt-8"><Check rows={toCheck} via={via} all /></div>}
    </>
  )
}

// drafts Claude saved that the writer checks, adds images to and sends to QA1
function Check({ rows, via, all }: { rows: Row[]; via: Map<string, string | null>; all?: boolean }) {
  return (
    <section className="mb-6">
      <h2 className="mb-3 text-[22px]">Written by Claude: add a photo and send to QA1 <span className="pill">{rows.length}</span></h2>
      <div className="panel divide-y divide-line p-0">
        {rows.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <b>{i.keyword || i.title}</b><span className="sm">{all ? `${i.client} · ` : ''}{cap(typeOne(i, i.kind))} · written with {via.get(i.id)}</span>
            <StatusPill status={i.status} kind={i.kind} />
            <Link href={itemHref(i)} className="btn btn-sm ml-auto">Check it →</Link>
          </div>
        ))}
      </div>
    </section>
  )
}
