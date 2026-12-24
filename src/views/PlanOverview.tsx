import Link from 'next/link'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { db } from '@/db'
import { clients, contentItems } from '@/db/schema'
import { addMonths, cap, hasIntent, intentLabel, itemHref, monthLabel, statusLabel, thisMonth, toPeriod, typeOne } from '@/lib/seo'
import { requirePage, can, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { WRITER_KINDS, dailyCap, spentToday, writerProblems, writerReady } from '@/lib/aiWriter'
import { writerOn } from '@/lib/writerEnv'
import { approveAcross, cancelWriting, retryWriting } from '@/actions/aiWriter'
import { IntentSelect } from '@/components/IntentSelect'
import { PageHead } from '@/components/PageHead'
import { MonthStep } from '@/components/seo'
import { ClientLogo } from '@/components/ClientLogo'
import { AutoSubmit } from '@/components/Buttons'

// Plan (SEO header): every planned keyword of the month, one box per client (like QA), for the team to review and send to the
// Claude API writer (Content calendar: Sign off). Keywords are added on each client's Plan tab (src/views/Plan.tsx);
// what Claude flags or can't write shows here with its reason, and on Content writing.
const SHOW = [['all', 'All'], ['waiting', 'Waiting for review'], ['claude', 'With Claude'], ['written', 'Written'], ['stuck', 'Flagged or couldn’t write']] as const
const SHOW_OFF = ['all', 'waiting', 'written'] // with the API writer off
type Show = (typeof SHOW)[number][0]

export async function PlanOverview({ sp }: { sp: { m?: string; c?: string; s?: string } }) {
  const me = await requirePage('calendar')
  const approves = can(me, 'calendar', 'signoff')
  if (!approves && !can(me, 'calendar', 'edit')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const m = toPeriod(sp.m) ?? addMonths(thisMonth(), 1)
  const api = writerOn()
  const show: Show = SHOW.some(([k]) => k === sp.s) ? (sp.s as Show) : 'all'

  const all = (await db.select({
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, intent: contentItems.intent,
    aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, content: contentItems.content, clientId: clients.id, client: clients.name, slug: clients.slug, contentTypes: clients.contentTypes, logoUrl: clients.logoUrl, website: clients.website,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), eq(contentItems.period, m), inArray(contentItems.kind, WRITER_KINDS), inArray(contentItems.status, ['planned', 'drafting', 'needs_image'])))
    .orderBy(asc(clients.name), asc(contentItems.kind), asc(contentItems.keyword)))
    .filter((r) => (r.keyword || r.title) && (!(r.content ?? '').trim() || r.aiStatus))
  type Row = (typeof all)[number]

  const empty = (r: Row) => !(r.content ?? '').trim()
  const noIntent = (r: Row) => hasIntent(r.kind) && !r.intent
  const group = (r: Row): Show => (!api && r.aiStatus === 'queued' ? 'waiting' : ['queued', 'writing'].includes(r.aiStatus ?? '') ? 'claude' : r.aiStatus === 'written' ? 'written' : ['flagged', 'failed'].includes(r.aiStatus ?? '') ? 'stuck' : 'waiting')
  const clientList = [...new Map(all.map((r) => [r.slug, r.client])).entries()]
  const shownCount = (slug: string) => all.filter((r) => r.slug === slug && (show === 'all' || group(r) === show)).length
  const inClient = all.filter((r) => !sp.c || r.slug === sp.c)
  const rows = inClient.filter((r) => show === 'all' || group(r) === show)
  const isWaiting = (r: Row) => !r.aiStatus && empty(r) && !noIntent(r)
  const waiting = rows.filter(isWaiting)
  // a blog's intent can be changed here until Claude starts on it (the action checks Edit on blogs)
  const intentOpen = (r: Row) => hasIntent(r.kind) && !['writing', 'written'].includes(r.aiStatus ?? '')
  const boxes = [...new Set(rows.map((r) => r.clientId))].map((id) => ({ id, rows: rows.filter((r) => r.clientId === id) }))
  const [spent, ready, missing] = [await spentToday(), await writerReady(), await writerProblems()]
  // with the Claude API writer off there's nothing to send: the keywords are written from Content writing
  const sends = approves && api

  const href = (x: { m?: string; c?: string; s?: string }) => {
    const v = { m: m === addMonths(thisMonth(), 1) ? '' : m.slice(0, 7), c: sp.c ?? '', s: show === 'all' ? '' : show, ...x }
    const p = new URLSearchParams(Object.entries(v).filter(([, val]) => val) as [string, string][])
    return `/seo/plan${p.size ? `?${p}` : ''}`
  }
  const here = href({})

  const state = (r: Row) => {
    const note = r.aiNote && <span className="sm block whitespace-pre-line">{r.aiNote}</span>
    switch (r.aiStatus) {
      case 'queued': return api ? <span className="pill pill-blue">Queued</span> : <Link href={`/seo/writing?c=${r.slug}`} className="sm text-orange-soft">On Content writing</Link>
      case 'writing': return <span className="pill pill-orange">Claude is writing it</span>
      case 'written': return <span className="grid gap-1"><span className="pill pill-green w-fit">Written · {statusLabel(r.status, r.kind)}</span>{note}</span>
      case 'flagged': return <span className="grid gap-1"><span className="pill pill-amber w-fit">Flagged by Claude</span>{note}</span>
      case 'failed': return <span className="grid gap-1"><span className="pill pill-red w-fit">Couldn’t write it</span>{note}</span>
      default: return noIntent(r) ? <span className="text-[13px] text-amber">Needs a search intent first</span> : empty(r) ? <span className="sm">Waiting for review</span> : <span className="sm">Started by hand</span>
    }
  }

  return (
    <>
      <PageHead title="Plan"><MonthStep month={m} href={(x) => href({ m: x === addMonths(thisMonth(), 1) ? '' : x.slice(0, 7) })} /></PageHead>
      <p className="-mt-3 mb-4 max-w-3xl text-[13px] text-muted">
        Every keyword planned for {monthLabel(m)}, client by client. {api
          ? <>Review them against the client’s strategy, tick the ones that are right and send them to Claude: it writes each one in full and sends it to QA1, saved as the person who sent it.</>
          : <>Review them against the client’s strategy and set each blog’s search intent, then write them on <Link href="/seo/writing" className="text-orange-soft">Content writing</Link>: copy each keyword’s prompt into Claude.</>}
        {' '}Keywords are added on each client’s Plan tab. {api && ready ? `Today: about $${spent.toFixed(2)} of $${dailyCap()}.` : ''}
      </p>
      {api && missing.length > 0 && (<p className="mb-4 text-[13px] text-amber">The Claude API writer isn’t running on this server yet, so keywords sent to Claude wait in the queue. Still needed: {missing.join(', ')}. Settings in .env need a restart of the hub.</p>)}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="chips" aria-label="Show">{SHOW.filter(([k]) => api || SHOW_OFF.includes(k)).map(([k, label]) => (
          <Link key={k} href={href({ s: k === 'all' ? '' : k })} aria-current={show === k ? 'page' : undefined}>{label}<b>{k === 'all' ? inClient.length : inClient.filter((r) => group(r) === k).length}</b></Link>
        ))}</nav>
        {clientList.length > 1 && (
          <form method="get" action="/seo/plan" className="flex items-center gap-2">
            {m !== addMonths(thisMonth(), 1) && <input type="hidden" name="m" value={m.slice(0, 7)} />}
            {show !== 'all' && <input type="hidden" name="s" value={show} />}
            <AutoSubmit>
              <select name="c" defaultValue={sp.c ?? ''} aria-label="Client" className="w-auto">
                <option value="">All clients ({clientList.reduce((n, [slug]) => n + shownCount(slug), 0)})</option>
                {clientList.map(([slug, name]) => <option key={slug} value={slug}>{name} ({shownCount(slug)})</option>)}
              </select>
            </AutoSubmit>
            <noscript><button className="btn btn-sm">Show</button></noscript>
          </form>
        )}
      </div>

      {rows.length === 0
        ? <div className="panel text-center text-muted">{all.length ? 'No keywords here with these filters.' : <>Nothing planned for {monthLabel(m)} yet. Add keywords on a client’s Plan tab, from <Link href="/seo" className="text-orange-soft">Clients</Link>.</>}</div>
        : (
          <form action={approveAcross.bind(null, m, here)} className="grid gap-4">
            {waiting.map((r) => <input key={r.id} type="hidden" name="waiting" value={r.id} />)}
            {boxes.map((box) => { const c = box.rows[0], open = box.rows.filter(isWaiting)
              return (
                <section key={box.id} className="panel p-0">
                  <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
                    <ClientLogo client={{ name: c.client, logoUrl: c.logoUrl, website: c.website }} size={30} />
                    <b className="font-display text-[22px] font-normal">{c.client}</b><span className="pill">{box.rows.length}</span>
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      {sends && open.length > 0 && <button name="all" value={box.id} className="btn btn-sm">Send all {open.length} waiting to Claude</button>}
                      <Link href={`/seo/clients/${c.slug}/plan?m=${m.slice(0, 7)}`} className="btn btn-sm btn-ghost">Open plan</Link>
                    </span>
                  </div>
                  <div className="overflow-x-auto p-1.5"><table className="table min-w-[900px] table-fixed text-[13px]">
                    {/* the same fixed widths in every client's box, so the columns line up down the page; Keyword takes the rest */}
                    <colgroup>{sends && <col className="w-11" />}<col /><col className="w-[110px]" /><col className="w-[190px]" /><col className="w-[220px]" /><col className="w-[200px]" /></colgroup>
                    <thead><tr>{sends && <th />}<th>Keyword</th><th>Type</th><th>Search intent</th><th>State</th><th /></tr></thead>
                    <tbody>{box.rows.map((r) => {
                      const at = [r.clientId, r.slug, m] as const
                      return (
                        <tr key={r.id}>
                          {sends && <td>{isWaiting(r) && <input type="checkbox" name="ids" value={r.id} aria-label={`Send ${r.keyword || r.title} to Claude`} />}</td>}
                          <td className="break-words"><Link href={itemHref(r)} className="font-semibold">{r.keyword || r.title}</Link></td>
                          <td className="sm">{cap(typeOne(r, r.kind))}</td>
                          <td className="sm">{!hasIntent(r.kind) ? '—' : intentOpen(r) ? <IntentSelect id={r.id} value={r.intent} label={r.keyword || r.title || ''} /> : intentLabel(r.intent) ?? '—'}</td>
                          <td className="break-words">{state(r)}</td>
                          <td className="text-right whitespace-nowrap">{sends && (
                            r.aiStatus === 'queued' ? <button formAction={cancelWriting.bind(null, ...at, r.id, here)} className="btn btn-sm btn-ghost">Take back</button>
                            : r.aiStatus === 'flagged' ? <><button formAction={retryWriting.bind(null, ...at, r.id, true, here)} className="btn btn-sm">Write anyway</button> <button formAction={retryWriting.bind(null, ...at, r.id, false, here)} className="btn btn-sm btn-ghost">Check again</button></>
                            : r.aiStatus === 'failed' ? <button formAction={retryWriting.bind(null, ...at, r.id, false, here)} className="btn btn-sm">Retry</button> : null
                          )}</td>
                        </tr>
                      )
                    })}</tbody>
                  </table></div>
                </section>
              ) })}
            {sends && waiting.length > 0 && (
              <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap gap-2 bg-bg px-1 py-3">
                <button className="btn btn-primary btn-sm">Send the ticked ones to Claude</button>
                <button name="all" value="1" className="btn btn-sm">Send all {waiting.length} waiting to Claude</button>
              </div>
            )}
            {api && !approves && <p className="sm m-0">Sending keywords to Claude needs Content calendar: Sign off. A super admin can change your Page access.</p>}
          </form>
        )}
    </>
  )
}
