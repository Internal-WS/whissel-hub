import Link from 'next/link'
import { eq, inArray } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { seoClient, seoClients } from '@/lib/seoData'
import { KIND_LABEL, shortUrl } from '@/lib/format'
import { cap, itemHref, monthLabel, normKw, thisMonth, toPeriod, typesFor } from '@/lib/seo'
import { requirePage, can, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { strategyToPlan } from '@/lib/docflow'
import { strategyKeywords, type StrategyKeyword } from '@/lib/strategyKeywords'
import { PageHead } from '@/components/PageHead'
import { Stat } from '@/components/Stat'
import { RUNWAY_WARN_MONTHS, keywordRunway, monthsText } from '@/lib/keywordRunway'

// The strategy checklist (Plan → a client → View strategy), laid out like the team's "Strategy checklist" sheet: every
// content piece in the client's strategy (the approved copy, or the live sections before there is one; items it gives a
// type) with a Done tick (live, or a page the strategy says is live already),
// its type, where it is (Live, Approved or scheduled, In review, Writing, Planned, Not started), the live link, keyword,
// priority, the month and notes. Without a client: the Summary, one row per client. Read only; content calendar
// Edit or Sign off, like the Plan page.
type Item = { id: string; clientId: string; keyword: string | null; kind: string; period: string | null; status: string; liveUrl: string | null }
type Stage = 'Live' | 'Approved or scheduled' | 'In review' | 'Writing' | 'Planned' | 'Not started'
const stageOf = (i: Item | undefined): Stage => !i ? 'Not started'
  : ['published', 'optimized'].includes(i.status) ? 'Live'
  : ['approved', 'scheduled'].includes(i.status) ? 'Approved or scheduled'
  : i.status === 'drafting' ? 'Writing'
  : ['planned', 'ready'].includes(i.status) ? 'Planned' : 'In review'
const TONE: Record<Stage, string> = { Live: 'pill-green', 'Approved or scheduled': 'pill-orange', 'In review': 'pill-blue', Writing: 'pill-amber', Planned: '', 'Not started': 'bg-transparent text-muted ring-1 ring-line' }

// one client's checklist: each strategy item with its deliverable in the hub (matched by keyword)
async function checklist(client: { id: string }, items: Item[]) {
  const plan = await strategyToPlan(client.id)
  const mine = new Map<string, Item>()
  for (const i of items) { const k = normKw(i.keyword); if (i.clientId === client.id && k && !mine.has(k)) mine.set(k, i) }
  // only content pieces (items the strategy gives a type); a page it marks live already counts as done unless the hub is refreshing it
  const rows = strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? thisMonth()).filter((k) => k.kind).map((k) => {
    const it = mine.get(k.key), stage: Stage = k.live && (!it || stageOf(it) === 'Planned') ? 'Live' : stageOf(it)
    return { k, it, stage }
  })
  const done = (l: typeof rows) => l.filter((r) => r.stage === 'Live').length
  const blogs = rows.filter((r) => r.k.kind === 'blog'), pages = rows.filter((r) => r.k.kind !== 'blog')
  return { plan, rows, sum: { done: done(rows), total: rows.length, blogsDone: done(blogs), blogs: blogs.length, pagesDone: done(pages), pages: pages.length } }
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–')
const itemsOf = (ids: string[]) => ids.length ? db.select({ id: contentItems.id, clientId: contentItems.clientId, keyword: contentItems.keyword, kind: contentItems.kind, period: contentItems.period, status: contentItems.status, liveUrl: contentItems.liveUrl })
  .from(contentItems).where(ids.length === 1 ? eq(contentItems.clientId, ids[0]) : inArray(contentItems.clientId, ids)) : Promise.resolve([] as Item[])

export async function PlanStrategy({ sp }: { sp: { c?: string; t?: string; show?: string } }) {
  const me = await requirePage('calendar')
  if (!can(me, 'calendar', 'edit') && !can(me, 'calendar', 'signoff')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  if (!sp.c) return <Summary />
  const client = await seoClient(sp.c), back = `/seo/plan?c=${client.slug}`
  const [{ plan, rows: all, sum }, [run]] = await Promise.all([itemsOf([client.id]).then((items) => checklist(client, items)), keywordRunway([client])])
  const types = typesFor(client, 'seo')
  const label = (kind: string | null) => (kind ? cap(types.find((t) => t.kind === kind)?.one ?? KIND_LABEL[kind] ?? kind) : '—')
  const kinds = [...new Set(all.map((r) => r.k.kind).filter((k): k is string => !!k))]
  const show = sp.show === 'open' || sp.show === 'new' ? sp.show : ''
  const rows = all.filter((r) => (!sp.t || r.k.kind === sp.t) && (show !== 'open' || r.stage !== 'Live') && (show !== 'new' || r.stage === 'Not started'))
  const href = (q: { t?: string; show?: string }) => `/seo/plan/strategy?${new URLSearchParams({ c: client.slug, ...(q.t ? { t: q.t } : {}), ...(q.show ? { show: q.show } : {}) })}`
  const stage = (k: StrategyKeyword, it: Item | undefined) => all.find((r) => r.k.key === k.key)?.stage ?? stageOf(it)
  const notes = (k: StrategyKeyword, it: Item | undefined) => [
    k.live && (stage(k, it) === 'Live' ? 'Already live on the site' : 'Live page: being refreshed'),
    it?.period && k.month && it.period !== k.month && `Strategy month: ${monthLabel(k.month)}`,
    it && normKw(it.keyword) === k.key && it.keyword !== k.keyword && `In the hub as: ${it.keyword}`,
  ].filter(Boolean).join(' · ')

  return (
    <>
      <PageHead label={client.name} title="Strategy checklist">
        <Link href="/seo/plan/strategy" className="btn btn-sm btn-ghost">All clients</Link>
        {can(me, 'strategy') && <Link href={`/seo/clients/${client.slug}/strategy`} className="btn btn-sm btn-ghost">Open the strategy</Link>}
        <Link href={back} className="btn btn-sm">Back to the plan</Link>
      </PageHead>
      <div className="stats grid-cols-2 lg:grid-cols-4">
        <Stat label="Done" value={<>{sum.done} <span className="text-[22px] text-muted">of {sum.total}</span></>} note={`${pct(sum.done, sum.total)} live`} />
        <Stat label="Blogs done" value={<>{sum.blogsDone} <span className="text-[22px] text-muted">of {sum.blogs}</span></>} note={`${pct(sum.blogsDone, sum.blogs)} of the blog topics`} />
        <Stat label="Pages done" value={<>{sum.pagesDone} <span className="text-[22px] text-muted">of {sum.pages}</span></>} note={`${pct(sum.pagesDone, sum.pages)} of the pages`} />
        <Stat label="Months of keywords left" value={run.months == null ? '–' : (Math.floor(run.months * 2) / 2).toString()} note={`${run.left} left${run.perMonth ? ` at ${run.perMonth} a month` : ''}`} />
      </div>
      {run.months != null && run.months < RUNWAY_WARN_MONTHS && <p className="note-warn mb-4">{client.name} has {monthsText(run.months)} of keywords left. Plan the rest of the strategy, or start its next version with new topics.</p>}
      {!plan.sections.length ? <p className="panel p-5 text-[14px]">{client.name} has no strategy in the hub yet.</p> : !all.length ? <p className="panel p-5 text-[14px]">{client.name}’s strategy has no keyword or topic tables the hub can read.</p> : (
        <div className="grid gap-3">
          <p className="sm m-0">{plan.approved ? `The approved strategy (version ${plan.round}).` : <span className="text-amber">The strategy hasn’t been approved yet, so this reads it as it is now.</span>} Done means live. Each item is matched to its deliverable in the hub by keyword.</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <nav className="chips" aria-label="Type">
              <Link href={href({ show })} aria-current={!sp.t ? 'page' : undefined}>All types</Link>
              {kinds.map((k) => <Link key={k} href={href({ t: k, show })} aria-current={sp.t === k ? 'page' : undefined}>{label(k)}</Link>)}
            </nav>
            <nav className="seg ml-auto" aria-label="Show">
              <Link href={href({ t: sp.t })} aria-current={!show ? 'page' : undefined}>All</Link>
              <Link href={href({ t: sp.t, show: 'open' })} aria-current={show === 'open' ? 'page' : undefined}>Not done</Link>
              <Link href={href({ t: sp.t, show: 'new' })} aria-current={show === 'new' ? 'page' : undefined}>Not started</Link>
            </nav>
          </div>
          <div className="panel overflow-x-auto p-1.5"><table className="table min-w-[1100px] text-[13px]">
            <thead><tr><th className="w-12 text-center">Done</th><th>Strategy item</th><th>Type</th><th>Status</th><th>Live link</th><th>Keyword</th><th>Priority</th><th>Month</th><th>Notes</th></tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan={9} className="py-6 text-center text-muted">Nothing matches.</td></tr>}
              {rows.map(({ k, it, stage }) => (
                <tr key={k.key} className={stage === 'Live' ? 'text-muted' : ''}>
                  <td className="text-center"><span aria-label={stage === 'Live' ? 'Done' : 'Not done'} className={`inline-grid size-[18px] place-items-center rounded border text-[12px] font-bold ${stage === 'Live' ? 'border-transparent bg-grad text-white' : 'border-line'}`}>{stage === 'Live' ? '✓' : ''}</span></td>
                  <td className="max-w-[22rem] break-words">{it ? <Link href={itemHref(it)} className={`font-semibold no-underline hover:underline ${stage === 'Live' ? '' : 'text-ink'}`}>{k.title || k.keyword}</Link> : <span className="font-semibold text-ink">{k.title || k.keyword}</span>}</td>
                  <td className="whitespace-nowrap">{label(k.kind)}</td>
                  <td><span className={`pill ${TONE[stage]}`}>{stage}</span></td>
                  <td className="max-w-[14rem] truncate">{it?.liveUrl ? <a href={it.liveUrl} target="_blank" rel="noreferrer" className="text-orange-soft no-underline hover:underline">{shortUrl(it.liveUrl)}</a> : k.live && k.path ? <span className="text-muted">{k.path}</span> : ''}</td>
                  <td className="max-w-[16rem] break-words">{k.keyword}</td>
                  <td className="whitespace-nowrap">{k.priority ?? ''}</td>
                  <td className="whitespace-nowrap">{it?.period ? monthLabel(it.period) : k.month ? <span className="text-muted">{monthLabel(k.month)}</span> : ''}</td>
                  <td className="max-w-[18rem] text-[12.5px] text-muted">{notes(k, it)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </>
  )
}

// the Summary: one row per SEO client, like the sheet's first tab
async function Summary() {
  const { clients } = await seoClients()
  const items = await itemsOf(clients.map((c) => c.id))
  const list = await Promise.all(clients.map(async (c) => ({ c, sum: (await checklist(c, items)).sum })))
  const t = list.reduce((a, { sum }) => ({ done: a.done + sum.done, total: a.total + sum.total }), { done: 0, total: 0 })
  return (
    <>
      <PageHead label="Plan" title="Strategy checklist">
        <Link href="/seo?view=planning" className="btn btn-sm">Back to planning</Link>
      </PageHead>
      <div className="panel overflow-x-auto p-1.5"><table className="table min-w-[860px] text-[13px]">
        <thead><tr><th>Client</th><th className="num">Done</th><th className="num">Total</th><th className="w-[22%]">% done</th><th className="num">Blogs done</th><th className="num">Blog topics</th><th className="num">Pages done</th><th className="num">Pages</th></tr></thead>
        <tbody>{list.map(({ c, sum }) => (
          <tr key={c.id} className="rowlink">
            <td><Link href={`/seo/plan/strategy?c=${c.slug}`} className="font-semibold no-underline hover:underline">{c.name}</Link></td>
            <td className="num"><b>{sum.done}</b></td>
            <td className="num">{sum.total || <span className="text-muted">No strategy</span>}</td>
            <td><div className="flex items-center gap-2.5"><div className="progress min-w-0 flex-1"><i style={{ width: pct(sum.done, sum.total) === '–' ? '0%' : pct(sum.done, sum.total) }} /></div><span className="w-10 text-right tabular-nums">{pct(sum.done, sum.total)}</span></div></td>
            <td className="num">{sum.blogsDone}</td>
            <td className="num">{sum.blogs}</td>
            <td className="num">{sum.pagesDone}</td>
            <td className="num">{sum.pages}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><td className="pt-3 font-semibold">All clients</td><td className="num pt-3"><b>{t.done}</b></td><td className="num pt-3">{t.total}</td><td className="pt-3 tabular-nums">{pct(t.done, t.total)}</td><td colSpan={4} /></tr></tfoot>
      </table></div>
    </>
  )
}
