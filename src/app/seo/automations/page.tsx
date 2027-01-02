import Link from 'next/link'
import { redirect } from 'next/navigation'
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { aiRuns, clients, contentItems, routineRuns, statusLog } from '@/db/schema'
import { requireAgency, can } from '@/lib/perm'
import { seoClients, team } from '@/lib/seoData'
import { hiddenIds, notHidden } from '@/lib/hidden'
import { routineConfigured } from '@/lib/routine'
import { runClaude } from '@/actions/routine'
import { Submit } from '@/components/Buttons'
import { WRITER_FROM, WRITER_KINDS } from '@/lib/aiWriter'
import { homeFor } from '@/lib/access'
import { withFlash } from '@/lib/flash'
import { cap, itemHref, itemName, personName, torontoDay, typeOne, when } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { AutomationTabs } from '@/components/AutomationTabs'
import { ClientLogo } from '@/components/ClientLogo'
import { StatusPill } from '@/components/seo'
import { cancelWriting, retryWriting } from '@/actions/aiWriter'

type SP = { s?: string; c?: string }
type AiState = 'queued' | 'writing' | 'written' | 'flagged' | 'failed'
const STATES: [AiState, string, string][] = [
  ['queued', 'Queued', ''], ['writing', 'Writing now', 'pill-orange'], ['written', 'Written', 'pill-green'], ['flagged', 'Flagged', 'pill-amber'], ['failed', 'Failed', 'pill-red'],
]
const HERE = '/seo/automations'

// how long something took or has waited, in plain words
const took = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days` }

// Automations → AI queue: every keyword handed to the AI to write (Ready to write, the Claude API writer or an agent through
// the connector) with where it is, how long it waited and took, what it cost and any error; and the publishing that's
// waiting or overdue. Content writing (by hand) and Publishing are the tab's other two pages.
export default async function Automations({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireAgency(), sp = await searchParams
  if (!can(me, 'writing') && !can(me, 'publishing')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const signs = can(me, 'calendar', 'signoff')
  const people = await team()
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || ''

  // everything handed to the AI: waiting in the queue, being written, and what came back in the last 30 days
  const since = new Date(Date.now() - 30 * 86400000), hidden = await hiddenIds()
  const items = await db.select({
    id: contentItems.id, clientId: contentItems.clientId, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title,
    period: contentItems.period, slot: contentItems.slot, aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, approvedAt: contentItems.approvedAt, approvedBy: contentItems.approvedBy,
    client: clients.name, slug: clients.slug, logoUrl: clients.logoUrl, website: clients.website, contentTypes: clients.contentTypes,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, hidden), inArray(contentItems.kind, WRITER_KINDS), or(
      and(inArray(contentItems.status, WRITER_FROM), or(isNull(contentItems.aiStatus), inArray(contentItems.aiStatus, ['queued', 'writing', 'failed']))),
      inArray(contentItems.aiStatus, ['writing', 'flagged', 'failed']),
      and(eq(contentItems.aiStatus, 'written'), gte(contentItems.approvedAt, since)),
    )))
    .orderBy(sql`${contentItems.approvedAt} desc nulls last`)
  // when each queued one went to Ready to write (approved_at is set by the writer's approval; older ones from status_log)
  const readyAt = new Map((items.length ? await db.select({ itemId: statusLog.itemId, at: sql<Date>`max(${statusLog.createdAt})` }).from(statusLog)
    .where(and(inArray(statusLog.itemId, items.map((i) => i.id)), eq(statusLog.toStatus, 'ready'), eq(statusLog.undone, false))).groupBy(statusLog.itemId) : []).map((r) => [r.itemId, new Date(r.at)]))
  const runs = items.length ? await db.select().from(aiRuns).where(inArray(aiRuns.itemId, items.map((i) => i.id))).orderBy(desc(aiRuns.startedAt)) : []
  const state = (i: (typeof items)[number]): AiState => (i.aiStatus === 'writing' || i.aiStatus === 'written' || i.aiStatus === 'flagged' || i.aiStatus === 'failed' ? i.aiStatus : 'queued')
  const rows = items.map((i) => {
    const mine = runs.filter((r) => r.itemId === i.id), last = mine[0], sent = i.approvedAt ?? readyAt.get(i.id) ?? null
    return {
      ...i, state: state(i), sent, runs: mine.length, cost: mine.reduce((n, r) => n + Number(r.costUsd), 0),
      started: last?.startedAt ?? null, finished: last?.finishedAt ?? null, error: i.aiNote || last?.note || null,
    }
  })
  const clientsIn = [...new Map(rows.map((r) => [r.slug, r.client])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const shown = rows.filter((r) => (!sp.s || r.state === sp.s) && (!sp.c || r.slug === sp.c))
  const n = (s: AiState) => rows.filter((r) => r.state === s && (!sp.c || r.slug === sp.c)).length
  const link = (x: { s?: string; c?: string }) => { const p = new URLSearchParams(); const s = 's' in x ? x.s : sp.s, c = 'c' in x ? x.c : sp.c; if (s) p.set('s', s); if (c) p.set('c', c); return `${HERE}${p.size ? `?${p}` : ''}` }
  const from = link({})

  // publishing: approved work waiting for a date, dated and due, and scheduled pages past their date with no live URL
  const today = torontoDay()
  const pub = can(me, 'publishing') ? await db.select({ id: contentItems.id, kind: contentItems.kind, status: contentItems.status, publishDate: contentItems.publishDate, liveUrl: contentItems.liveUrl })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, hidden), inArray(contentItems.status, ['approved', 'scheduled']))) : []
  const noDate = pub.filter((r) => r.status === 'approved' && !r.publishDate).length
  const due = pub.filter((r) => r.status === 'approved' && r.publishDate && r.publishDate <= today).length
  const late = pub.filter((r) => r.status === 'scheduled' && r.publishDate && r.publishDate < today && r.kind !== 'gbp' && !r.liveUrl).length
  const scheduled = pub.filter((r) => r.status === 'scheduled').length

  const now = Date.now()
  // "Run Claude now": the agency's Claude Code routine, which works through the writing queue with the connector
  // (src/lib/routine.ts). Content calendar: Sign off starts it; everyone here sees the last runs.
  const ready = routineConfigured()
  const waiting = await db.select({ clientId: contentItems.clientId, n: sql<number>`count(*)::int` }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, hidden), eq(contentItems.status, 'ready'), or(isNull(contentItems.aiStatus), sql`${contentItems.aiStatus} <> 'writing'`))).groupBy(contentItems.clientId)
  const waitingAll = waiting.reduce((n, w) => n + w.n, 0)
  const runClients = signs && ready ? (await seoClients()).clients.filter((c) => waiting.some((w) => w.clientId === c.id)) : []
  const fires = await db.select({ id: routineRuns.id, at: routineRuns.createdAt, byUser: routineRuns.byUser, max: routineRuns.max, url: routineRuns.sessionUrl, error: routineRuns.error, client: clients.name })
    .from(routineRuns).leftJoin(clients, eq(clients.id, routineRuns.clientId)).orderBy(desc(routineRuns.createdAt)).limit(5)

  return (
    <>
      <AutomationTabs at="queue" />
      <PageHead title="Automations" label="AI queue" />
      <section className="panel mb-6 grid gap-3" aria-labelledby="run-claude">
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid">
            <h2 id="run-claude" className="m-0 text-[24px]">Run Claude now</h2>
            <span className="sm">Starts the agency’s Claude routine on our Claude plan: it writes keywords from the queue and saves them here. {waitingAll} waiting.</span>
          </div>
          {signs && ready && waitingAll > 0 && (
            <form action={runClaude} className="ml-auto flex flex-wrap items-center gap-2">
              <select name="client" defaultValue="" aria-label="Which client" className="w-auto"><option value="">Every client ({waitingAll})</option>{runClients.map((c) => <option key={c.id} value={c.id}>{c.name} ({waiting.find((w) => w.clientId === c.id)?.n ?? 0})</option>)}</select>
              <label className="sm flex items-center gap-1.5">Up to<input name="max" type="number" min={1} max={20} defaultValue={5} className="w-16" aria-label="Most keywords to write" /></label>
              <Submit className="btn btn-primary btn-sm">Run Claude now</Submit>
            </form>
          )}
        </div>
        {!ready && <p className="sm m-0 text-amber">Not set up on this server yet: a super admin adds the routine’s CLAUDE_ROUTINE_ID and CLAUDE_ROUTINE_TOKEN to the server’s settings (docs/claude-routine.md).</p>}
        {fires.length > 0 && (
          <ul className="m-0 grid list-none gap-1 border-t border-line p-0 pt-3 text-[13px]">{fires.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <span className="text-muted">{when(r.at)}</span><span>{who(r.byUser) || 'Someone'} · {r.client ?? 'every client'} · up to {r.max}</span>
              {r.error ? <span className="text-red">{r.error}</span> : r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-orange-soft">Open the session ↗</a> : <span className="text-muted">Started</span>}
            </li>
          ))}</ul>
        )}
      </section>

      <nav aria-label="AI status" className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
        {STATES.map(([k, label]) => (
          <Link key={k} href={link({ s: sp.s === k ? '' : k })} aria-current={sp.s === k ? 'page' : undefined} className={`stat ${sp.s === k ? 'ring-2 ring-orange' : n(k) ? '' : 'opacity-50'}`}>
            <span>{label}</span><b className={k === 'failed' && n(k) ? 'text-red' : k === 'flagged' && n(k) ? 'text-amber' : ''}>{n(k)}</b>
            {k === 'written' && <small>last 30 days</small>}
          </Link>
        ))}
      </nav>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <nav className="chips" aria-label="Status"><Link href={link({ s: '' })} aria-current={!sp.s ? 'page' : undefined}>All<b>{rows.filter((r) => !sp.c || r.slug === sp.c).length}</b></Link>{STATES.map(([k, label]) => <Link key={k} href={link({ s: k })} aria-current={sp.s === k ? 'page' : undefined}>{label}<b>{n(k)}</b></Link>)}</nav>
        <form method="get" className="ml-auto">{sp.s && <input type="hidden" name="s" value={sp.s} />}
          <select name="c" defaultValue={sp.c ?? ''} aria-label="Client" className="w-auto"><option value="">All clients</option>{clientsIn.map(([s, name]) => <option key={s} value={s}>{name}</option>)}</select>
          <button className="btn btn-sm ml-2">Show</button>
        </form>
      </div>

      {shown.length ? (
        <div className="panel mb-10 overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Deliverable</th><th>AI status</th><th>Sent</th><th>Waited</th><th>Took</th><th className="text-right">Runs</th><th className="text-right">Cost</th><th /></tr></thead>
            <tbody>{shown.map((r) => {
              const tone = STATES.find(([k]) => k === r.state)?.[2] ?? ''
              const waited = r.sent ? (r.started && r.started >= r.sent ? r.started.getTime() : r.state === 'queued' ? now : null) : null
              return (
                <tr key={r.id}>
                  <td className="max-w-md">
                    <div className="flex items-center gap-3"><ClientLogo client={{ name: r.client, logoUrl: r.logoUrl, website: r.website }} size={30} />
                      <div className="grid min-w-0"><Link href={itemHref(r)} className="font-semibold no-underline hover:underline">{itemName(r)}</Link>
                        <span className="text-xs text-muted">{r.client} · {cap(typeOne({ contentTypes: r.contentTypes }, r.kind))}</span></div></div>
                    {r.error && (r.state === 'failed' || r.state === 'flagged') && <p className={`mt-1.5 mb-0 line-clamp-3 text-xs ${r.state === 'failed' ? 'text-red' : 'text-amber'}`}>{r.error}</p>}
                  </td>
                  <td><span className={`pill ${tone}`}>{STATES.find(([k]) => k === r.state)?.[1]}</span><div className="mt-1"><StatusPill status={r.status} kind={r.kind} /></div></td>
                  <td className="sm whitespace-nowrap">{r.sent ? when(r.sent) : '—'}{r.approvedBy && <div>by {who(r.approvedBy)}</div>}</td>
                  <td className="sm whitespace-nowrap">{r.sent && waited ? took(waited - r.sent.getTime()) : '—'}{r.state === 'queued' && r.sent && <div>so far</div>}</td>
                  <td className="sm whitespace-nowrap">{r.started ? (r.finished ? took(r.finished.getTime() - r.started.getTime()) : <>{took(now - r.started.getTime())}<div>so far</div></>) : '—'}</td>
                  <td className="sm text-right tabular-nums">{r.runs || '—'}</td>
                  <td className="sm text-right tabular-nums">{r.cost ? `$${r.cost.toFixed(2)}` : '—'}</td>
                  <td className="text-right whitespace-nowrap">
                    {signs && r.state === 'failed' && <form action={retryWriting.bind(null, r.clientId, r.slug, r.period ?? '', r.id, false, from)} className="inline"><button className="btn btn-sm">Retry</button></form>}
                    {signs && r.state === 'flagged' && <form action={retryWriting.bind(null, r.clientId, r.slug, r.period ?? '', r.id, true, from)} className="inline"><button className="btn btn-sm">Write anyway</button></form>}
                    {signs && r.state === 'queued' && r.status === 'ready' && <form action={cancelWriting.bind(null, r.clientId, r.slug, r.period ?? '', r.id, from)} className="inline"><button className="btn btn-sm btn-ghost">Take back</button></form>}
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      ) : <div className="panel mb-10 text-center text-muted">Nothing {sp.s ? STATES.find(([k]) => k === sp.s)?.[1].toLowerCase() : 'handed to the AI'}{sp.c ? ' for this client' : ''} right now.</div>}

      {can(me, 'publishing') && (
        <section>
          <h2 className="mb-1 text-[26px]">Publishing</h2>
          <p className="sm mb-3">Approved work on its way to the websites. Publishing isn’t done by the AI yet: once the publishing tool is connected, its runs and errors show here too.</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
            <Link href="/seo/publishing" className="stat"><span>Needs a publish date</span><b>{noDate}</b></Link>
            <Link href="/seo/publishing" className="stat"><span>Dated and due</span><b className={due ? 'text-amber' : ''}>{due}</b></Link>
            <Link href="/seo/publishing" className="stat"><span>Scheduled</span><b>{scheduled}</b></Link>
            <Link href="/seo/publishing" className="stat"><span>Late: no live URL</span><b className={late ? 'text-red' : ''}>{late}</b><small>past their date</small></Link>
          </div>
        </section>
      )}
    </>
  )
}
