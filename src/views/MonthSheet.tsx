import Link from 'next/link'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, type clients } from '@/db/schema'
import { ITEM_COLS } from '@/lib/seoData'
import { LIVE, NOT_STARTED, PLAN_OPEN, STATUSES, addMonths, dayOf, hasIntent, intentLabel, itemHref, itemName, monthLabel, planState, statusLabel, thisMonth, typesFor } from '@/lib/seo'
import { shortDay } from '@/lib/format'
import { can, itemRights, type Me } from '@/lib/perm'
import { WRITER_KINDS, dailyCap, spentToday, writerProblems } from '@/lib/aiWriter'
import { writerOn } from '@/lib/writerEnv'
import { addTopics, closeMonth } from '@/actions/plan'
import { approveIds, cancelWriting, retryWriting } from '@/actions/aiWriter'
import { IntentSelect } from '@/components/IntentSelect'
import { KeywordInput } from '@/components/KeywordInput'
import { IndexPill, StatusPill } from '@/components/seo'

// One client's deliverables of one type, a box per month: this month and the ones ahead open, past months folded into a
// dropdown with a one-line summary. The same view on the client's type tabs (Blogs, Location pages…) and on the Plan
// People with Content calendar access also get the planning controls: an add row under this month and the ones ahead, ticking planned
// keywords to send to Ready to write (Sign off), and moving a past month's unfinished work to this month. Keywords from
// the strategy are added on the client's "Choose from strategy" page (src/views/FromStrategy.tsx). Search and status filter.
type Client = Pick<typeof clients.$inferSelect, 'id' | 'slug' | 'name' | 'contentTypes'>


// marks which line of a row is the keyword
const KW = <span className="mr-1 flex-none text-[11px] font-bold tracking-wide text-orange-soft">KW:</span>
export async function MonthSheet({ me, client, kind, here, sp }: { me: Me; client: Client; kind: string; here: string; sp: { q?: string; s?: string; done?: string } }) {
  const t = typesFor(client, 'seo').find((x) => x.kind === kind)!
  const plans = can(me, 'calendar', 'edit'), approves = can(me, 'calendar', 'signoff')
  const now = thisMonth(), gbp = kind === 'gbp', idx = !gbp, writer = WRITER_KINDS.includes(kind)
  const q = (sp.q ?? '').trim(), s = sp.s ?? '', fq = q.toLowerCase(), filtered = !!(q || s)
  // the list's own columns plus what planning needs (whether an article exists, not the article itself)
  const all = await db.select({ ...ITEM_COLS, h1: contentItems.h1, intent: contentItems.intent, aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote,
    content: sql<string | null>`case when coalesce(btrim(${contentItems.content}), '') = '' then null else 'x' end` })
    .from(contentItems).where(and(eq(contentItems.clientId, client.id), eq(contentItems.kind, kind)))
  const rows = all.filter((i) => (!s || i.status === s) && (!fq || [i.keyword, i.title, i.body, i.liveUrl].join(' ').toLowerCase().includes(fq)))
  type Row = (typeof all)[number]

  // months: every month with work, plus this month to three ahead (to plan into) unless filtering
  const set = new Set(rows.map((r) => r.period).filter((p): p is string => !!p))
  if (!filtered) for (let k = 0; k <= 3; k++) set.add(addMonths(now, k))
  const ahead = [...set].filter((m) => m >= now).sort(), past = [...set].filter((m) => m < now).sort().reverse()
  const undated = rows.filter((r) => !r.period)
  // signed off = sent on past Planned (Ready to write and beyond), hidden unless asked for or filtering; ones the AI
  // couldn't write or flagged stay, since they need someone
  const signedOff = (r: Row) => r.status !== 'planned' && !['failed', 'flagged'].includes(r.aiStatus ?? '')
  const showDone = sp.done === '1' || filtered, hidden = showDone ? 0 : rows.filter(signedOff).length
  const shows = (r: Row) => showDone || !signedOff(r)
  const doneLink = `${here}${here.includes('?') ? '&' : '?'}done=1`
  const inMonth = (m: string) => rows.filter((r) => r.period === m).sort((a, b) => String(dayOf(a) ?? '9999').localeCompare(String(dayOf(b) ?? '9999')) || (a.slot ?? 0) - (b.slot ?? 0))

  const notStarted = (r: Row) => NOT_STARTED.includes(r.status) && !(r.content ?? '').trim() && r.aiStatus !== 'writing'
  const edit = (r: Row) => itemRights(me, r.kind, r.status).edit
  const typing = (r: Row) => plans && notStarted(r) && edit(r)
  const tick = (r: Row) => approves && writer && planState(r) === 'review' && edit(r)
  const open = (m: string) => rows.filter((r) => r.period === m && PLAN_OPEN.includes(r.status))
  const waiting = rows.filter(tick).length
  const at = (r: Row) => [client.id, client.slug, r.period ?? now] as const
  const api = (approves || plans) && writerOn() && writer ? { spent: await spentToday(), missing: await writerProblems() } : null

  const state = (r: Row) => {
    if (!PLAN_OPEN.includes(r.status) || !writer) return <StatusPill status={r.status} kind={r.kind} />
    const note = r.aiNote && <span className="sm block whitespace-pre-line">{r.aiNote}</span>
    switch (planState(r)) {
      case 'ready': return <span className="pill pill-blue">Ready to write</span>
      case 'claude': return <span className="pill pill-orange">Claude is writing it</span>
      case 'failed': return <span className="grid gap-1"><span className="pill pill-red w-fit">Claude couldn’t write it</span>{note}</span>
      case 'flagged': return <span className="grid gap-1"><span className="pill pill-amber w-fit">Flagged by Claude</span>{note}</span>
      case 'started': return <span className="pill pill-green">{statusLabel(r.status, r.kind)}</span>
      case 'needs_intent': return <span className="text-[13px] text-amber">Needs a search intent</span>
      default: return <span className="pill">Planned</span>
    }
  }
  const actions = (r: Row) => {
    if (!approves || !writer || !edit(r)) return null
    const p = planState(r), b = (label: string, act: (fd: FormData) => Promise<void>, ghost = true) => <button form="send" formAction={act} className={`btn btn-sm ${ghost ? 'btn-ghost' : ''}`}>{label}</button>
    if (p === 'ready') return b('Take back', cancelWriting.bind(null, ...at(r), r.id, here))
    if (p === 'flagged') return <>{b('Write anyway', retryWriting.bind(null, ...at(r), r.id, true, here), false)} {b('Check again', retryWriting.bind(null, ...at(r), r.id, false, here))}</>
    if (p === 'failed') return <>{b('Retry', retryWriting.bind(null, ...at(r), r.id, false, here), false)} {b('Take back', cancelWriting.bind(null, ...at(r), r.id, here))}</>
    return null
  }
  const head = <tr><th className="w-8" /><th>{gbp ? 'Post' : 'Keyword / page'}</th>{hasIntent(kind) && <th>Intent</th>}<th>Date</th><th>Status</th>{idx && <th>Indexing</th>}<th /></tr>
  const liveOf = (r: Row) => (gbp ? r.linkedUrl : r.liveUrl) || null
  // blogs past planning: the page title (H1, or the working title) on top and the keyword under it
  const titled = (r: Row) => { const t = (r.h1 || r.title || '').trim(); return r.kind === 'blog' && !typing(r) && r.keyword && t && t !== r.keyword ? t : '' }
  const row = (r: Row) => (
    <tr key={r.id}>
      <td>{tick(r) && <input type="checkbox" form="send" name="ids" value={r.id} aria-label={`Ready to write: ${itemName(r)}`} />}</td>
      <td className="max-w-md break-words">
        {!gbp && typing(r) ? <div className="flex items-center gap-1.5">{KW}<div className="min-w-0 flex-1"><KeywordInput id={r.id} value={r.keyword || r.title || ''} /></div></div>
          : titled(r) ? <><Link href={itemHref(r)} className="font-semibold no-underline hover:underline">{titled(r)}</Link><div className="sm truncate">{KW}{r.keyword}</div></>
          : <>{!gbp && r.keyword && itemName(r) === r.keyword && KW}<Link href={itemHref(r)} className="font-semibold no-underline hover:underline">{itemName(r)}</Link></>}
        {gbp || titled(r) ? gbp && <div className="sm truncate">{r.body}</div> : r.title && r.title !== r.keyword ? <Link href={itemHref(r)} className="sm block truncate no-underline hover:underline">{r.title}</Link> : null}
      </td>
      {hasIntent(kind) && <td>{typing(r) ? <IntentSelect id={r.id} value={r.intent} label={itemName(r)} /> : <span className="sm">{intentLabel(r.intent) ?? '—'}</span>}</td>}
      <td className="whitespace-nowrap text-muted">{dayOf(r) ? shortDay(dayOf(r)) : '—'}</td>
      <td className="max-w-xs">{state(r)}</td>
      {idx && <td>{LIVE.includes(r.status) ? <IndexPill status={r.indexStatus} /> : <span className="text-muted">—</span>}</td>}
      <td className="text-right whitespace-nowrap">
        {actions(r)} <Link href={itemHref(r)} className="btn btn-sm">View</Link>
        {liveOf(r) && <a href={liveOf(r) ?? undefined} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-ghost ml-1.5" title={liveOf(r) ?? undefined}>Live ↗</a>}
      </td>
    </tr>
  )
  const addRow = (m: string) => (
    <tr key={`add-${m}`}>
      <td />
      <td><div className="flex gap-2">
        <input form={`add-${m}`} name="keyword" placeholder={gbp ? 'Add a post idea' : 'Add a keyword'} aria-label={`New ${t.label.toLowerCase()} for ${monthLabel(m)}`} className="min-h-0 w-full py-1 text-[13px]" />
        {!gbp && <input form={`add-${m}`} name="title" placeholder="Working title (optional)" aria-label="Working title" className="min-h-0 w-full py-1 text-[13px]" />}
      </div></td>
      {hasIntent(kind) && <td><select form={`add-${m}`} name="intent" defaultValue="" aria-label="Search intent" className="min-h-0 py-1 text-[13px]"><option value="">Intent…</option><option value="informational">Informational</option><option value="commercial">Commercial</option><option value="transactional">Transactional</option><option value="navigational">Navigational</option></select></td>}
      <td colSpan={idx ? 3 : 2}><button form={`add-${m}`} className="btn btn-sm">Add</button></td>
      <td className="text-right">{!gbp && <Link href={`/seo/clients/${client.slug}/from-strategy?${new URLSearchParams({ m: m.slice(0, 7), t: kind, back: here })}`} className="btn btn-sm btn-ghost whitespace-nowrap">From strategy</Link>}</td>
    </tr>
  )
  const summary = (m: string, list: Row[]) => <>
    <b className="font-display text-[22px] font-normal">{monthLabel(m)}</b>
    <span className="pill">{list.length}{t.target && m ? ` of ${t.target}` : ''}</span>
    <span className="sm">{list.filter((r) => LIVE.includes(r.status)).length} live{m === now ? ' · this month' : ''}</span>
    {t.target > 0 && m && (() => {
      const signed = list.filter((r) => r.status !== 'planned').length, toSign = list.length - signed, w = (v: number) => `${Math.min(100, (v / t.target) * 100)}%`
      return <span className="flex h-2 w-40 overflow-hidden rounded-full bg-[#1b1b1b]" role="progressbar" aria-valuemin={0} aria-valuemax={t.target} aria-valuenow={list.length} aria-label={`${list.length} of ${t.target} planned`} title={`${signed} signed off, ${toSign} to sign off, ${Math.max(0, t.target - list.length)} still to plan`}>
        <i className="bg-grad" style={{ width: w(signed) }} /><i className="bg-[#6b6b6b]" style={{ width: w(Math.min(toSign, Math.max(0, t.target - signed))) }} />
      </span>
    })()}
  </>
  const adding = (list: Row[], m?: string) => !!m && plans && !filtered && !(t.target > 0 && list.length >= t.target)
  const table = (list: Row[], m?: string) => (list.length > 0 || adding(list, m)) && (
    <div className="overflow-x-auto border-t border-line p-1.5"><table className="table min-w-[900px] text-[13px]">
      <thead>{head}</thead>
      <tbody>{list.map(row)}{adding(list, m) && addRow(m!)}</tbody>
    </table></div>
  )

  return (
    <>
      {/* the forms the table's buttons and boxes belong to (forms can't sit inside table rows) */}
      <form id="send" action={approveIds.bind(null, client.id, here)} />
      {plans && !filtered && ahead.map((m) => <form key={m} id={`add-${m}`} action={addTopics.bind(null, client.id, kind, here)}><input type="hidden" name="month" value={m.slice(0, 7)} /></form>)}
      {plans && past.map((m) => open(m).length > 0 && <form key={m} id={`move-${m}`} action={closeMonth.bind(null, here)}>{open(m).map((r) => <input key={r.id} type="hidden" name="listed" value={r.id} />)}</form>)}

      <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-[#141414] px-4 py-2.5">
        <form method="get" className="flex flex-1 flex-wrap items-center gap-2.5">
          {/* keep the Plan page's client and type */}
          {[...new URLSearchParams(here.split('?')[1] ?? '')].filter(([k]) => k === 'c' || k === 't').map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input name="q" type="search" defaultValue={q} placeholder={`Search ${t.label.toLowerCase()}`} aria-label="Search" className="min-h-0 w-auto min-w-56 flex-1 py-1.5 text-[13px]" />
          <select name="s" defaultValue={s} aria-label="Status" className="min-h-0 w-auto py-1.5 text-[13px]"><option value="">All statuses</option>{STATUSES.map((x) => <option key={x} value={x}>{statusLabel(x, kind)}</option>)}</select>
          <button className="btn btn-sm">Filter</button>
          {filtered && <Link href={here} className="text-[13px] text-orange-soft">Clear</Link>}
          {!filtered && (sp.done === '1' ? <Link href={here} className="text-[13px] text-orange-soft">Hide signed off</Link> : hidden > 0 && <Link href={doneLink} className="text-[13px] text-orange-soft">Show signed off ({hidden})</Link>)}
        </form>
        {waiting > 0 && <button form="send" className="btn btn-primary btn-sm">Send ticked to Ready to write</button>}
      </div>
      {api && <p className={`mb-3 text-[13px] ${api.missing.length ? 'text-amber' : 'text-muted'}`}>{api.missing.length ? `The Claude API writer isn’t running on this server yet, so keywords Ready to write wait in the queue. Still needed: ${api.missing.join(', ')}.` : `Claude API writer today: about $${api.spent.toFixed(2)} of $${dailyCap()}.`}</p>}
      {filtered && <p className="sm mb-3">{rows.length} of {all.length} match.</p>}
      {filtered && !rows.length && <p className="panel text-center text-muted">Nothing matches these filters.</p>}

      <div className="grid gap-3">
        {ahead.map((m) => {
          const list = inMonth(m)
          return (
            <section key={m} className={`panel p-0 ${m === now ? 'ring-1 ring-orange/50' : ''}`}>
              <header className="flex flex-wrap items-center gap-3 px-5 py-3.5">{summary(m, list)}</header>
              {table(list.filter(shows), m) || <p className="sm m-0 border-t border-line px-5 py-3">{list.length ? 'All signed off.' : 'Nothing planned yet.'}</p>}
            </section>
          )
        })}
        {past.map((m) => {
          const list = inMonth(m), unfinished = open(m).length
          return (
            <details key={m} open={filtered} className="group panel p-0">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="text-muted transition-transform group-open:rotate-90">▸</span>
                {summary(m, list)}
                {unfinished > 0 && <span className="pill pill-amber">{unfinished} unfinished</span>}
                {plans && unfinished > 0 && <button form={`move-${m}`} name="move" value="all" className="btn btn-sm btn-ghost ml-auto">Move {unfinished} to {monthLabel(now)}</button>}
              </summary>
              {table(list.filter(shows)) || <p className="sm m-0 border-t border-line px-5 py-3">{list.length ? 'All signed off.' : 'Nothing planned.'}</p>}
            </details>
          )
        })}
        {undated.length > 0 && (
          <details open={filtered} className="group panel p-0">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="text-muted transition-transform group-open:rotate-90">▸</span>
              <b className="font-display text-[22px] font-normal">No month</b><span className="pill">{undated.length}</span>
            </summary>
            {table(undated.filter(shows)) || <p className="sm m-0 border-t border-line px-5 py-3">All signed off.</p>}
          </details>
        )}
      </div>

    </>
  )
}
