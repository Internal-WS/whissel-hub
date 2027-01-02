import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { seoClient } from '@/lib/seoData'
import { KIND_PATH, cap, monthLabel, normKw, thisMonth, toPeriod, typesFor } from '@/lib/seo'
import { requirePage, can, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { strategyToPlan } from '@/lib/docflow'
import { strategyKeywords, type StrategyKeyword } from '@/lib/strategyKeywords'
import { addFromStrategy } from '@/actions/plan'

// A client's "Choose from strategy" (the button at the top of the client page): the keywords the client's strategy
// calendar plans that the client doesn't have yet, by month. Ticked ones are added as Planned in their calendar month (this
// month, if theirs has passed), with the strategy's type, working title, URL slug and blog intent. Content calendar: Edit.
// From a month's "From strategy" button (?m=YYYY-MM&t=kind&back=…): that type's unplanned strategy keywords, the ones the
// calendar puts in that month ticked, all added to that month, then back to the month view.
export async function FromStrategy({ slug, sp = {} }: { slug: string; sp?: { m?: string; t?: string; back?: string } }) {
  const me = await requirePage('calendar')
  if (!can(me, 'calendar', 'edit')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const client = await seoClient(slug), now = thisMonth(), here = `/seo/clients/${slug}/from-strategy`
  const types = typesFor(client, 'seo').filter((t) => t.kind !== 'gbp')
  const plan = await strategyToPlan(client.id)
  const have = new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, client.id))).map((r) => normKw(r.k)))
  // keywords the calendar dates; ones whose type the client doesn't use (a strategy's "B2B page", "Core page"…) get a type picker
  const typed = (k: StrategyKeyword) => types.some((t) => t.kind === k.kind)
  const rows = strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? now)
    .filter((k) => k.month && !have.has(k.key))
  const earlier = rows.filter((k) => k.month! < now)
  const months = [...new Set(rows.map((k) => k.month!).filter((m) => m >= now))].sort()
  const groups: [string, string, StrategyKeyword[]][] = [
    ...(earlier.length ? [['earlier', `Earlier in the calendar · added to ${monthLabel(now)}`, earlier] as [string, string, StrategyKeyword[]]] : []),
    ...months.map((m) => [m, monthLabel(m), rows.filter((k) => k.month === m)] as [string, string, StrategyKeyword[]]),
  ]
  const label = (k: StrategyKeyword) => cap(types.find((t) => t.kind === k.kind)!.label)
  const typeCell = (k: StrategyKeyword, preset?: string) => typed(k)
    ? <><Link href={`/seo/clients/${slug}/${KIND_PATH[k.kind!]}`} className="text-muted no-underline hover:underline">{label(k)}</Link>{k.live ? ' · refresh' : ''}</>
    : <select name={`type_${k.key}`} defaultValue={preset ?? ''} aria-label={`Type for ${k.keyword}`} className="w-auto py-1 text-[13px]">
        <option value="">Choose type…</option>{types.map((t) => <option key={t.kind} value={t.kind}>{cap(t.label)}</option>)}
      </select>
  const month = toPeriod(sp.m), type = types.find((t) => t.kind === sp.t)
  if (month && month >= now) {
    const back = typeof sp.back === 'string' && /^\/seo\/(plan|work|clients\/[\w-]+\/[\w-]+)(\?[\w=&%.+-]*)?$/.test(sp.back) ? sp.back : `/seo/clients/${slug}/${type ? KIND_PATH[type.kind] : 'deliverables'}`
    const pick = strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? now)
      .filter((k) => !have.has(k.key) && (type ? k.kind === type.kind || (!typed(k) && !!k.month) : typed(k) || !!k.month))
      .sort((a, b) => Number(b.month === month) - Number(a.month === month) || (a.month ?? '9').localeCompare(b.month ?? '9'))
    const what = type ? type.label.toLowerCase() : 'deliverables'
    return (
      <form action={addFromStrategy.bind(null, client.id, month, back)} className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-[28px]">From strategy · {monthLabel(month)}</h2>
            <p className="sm m-0">{plan.approved ? `From the approved strategy (version ${plan.round}).` : plan.sections.length ? <span className="text-amber">The strategy hasn’t been approved yet, so this reads it as it is now.</span> : ''} {pick.length ? `${pick.length} ${what} in the strategy not planned yet. The ones the calendar puts in ${monthLabel(month)} come ticked; ticked ones go to ${monthLabel(month)}.` : ''}</p>
          </div>
          <div className="flex gap-2"><Link href={back} className="btn btn-sm btn-ghost">Back</Link>{pick.length > 0 && <button className="btn btn-primary btn-sm">Add ticked to {monthLabel(month)}</button>}</div>
        </div>
        {!plan.sections.length ? <p className="panel p-5 text-[14px]">{client.name} has no strategy in the hub yet. Add keywords under the month instead.</p>
          : !pick.length ? <p className="panel p-5 text-[14px]">Every {type ? type.one.toLowerCase() : 'keyword'} in {client.name}’s strategy is planned already.</p>
          : <div className="panel overflow-x-auto p-1.5"><table className="table text-[13px]">
            <thead><tr><th className="w-8" /><th>Keyword</th><th>Page</th><th>In the calendar</th><th>Type</th></tr></thead>
            <tbody>{pick.map((k) => (
              <tr key={k.key}>
                <td><input type="checkbox" name="pick" value={k.key} defaultChecked={k.month === month} aria-label={`Add ${k.keyword}`} /></td>
                <td className="break-words"><b>{k.keyword}</b>{k.live ? <span className="sm"> · refresh</span> : ''}</td>
                <td className="break-words">{k.title ?? ''}</td>
                <td className="sm whitespace-nowrap">{k.month ? monthLabel(k.month) : '—'}</td>
                <td className="sm whitespace-nowrap">{typeCell(k, type?.kind)}</td>
              </tr>
            ))}</tbody>
          </table></div>}
      </form>
    )
  }

  if (!plan.sections.length) return <div className="panel p-5 text-[14px]">{client.name} has no strategy in the hub yet. Add keywords under each type’s months instead.</div>
  if (!rows.length) return <div className="panel p-5 text-[14px]">Everything in {client.name}’s strategy calendar is planned already.</div>
  return (
    <form action={addFromStrategy.bind(null, client.id, '', here)} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[28px]">Choose from strategy</h2>
          <p className="sm m-0">{plan.approved ? `From the approved strategy (version ${plan.round}).` : <span className="text-amber">The strategy hasn’t been approved yet, so this reads it as it is now.</span>} {rows.length} keywords not planned yet. This month and next come ticked.</p>
        </div>
        <button className="btn btn-primary btn-sm">Add ticked to the plan</button>
      </div>
      {groups.map(([key, title, list]) => (
        <details key={key} open={key === now || key === months.find((m) => m > now) || key === 'earlier'} className="group panel p-0">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="text-muted transition-transform group-open:rotate-90">▸</span>
            <b className="font-display text-[22px] font-normal">{title}</b><span className="pill">{list.length}</span>
          </summary>
          <div className="overflow-x-auto border-t border-line p-1.5"><table className="table text-[13px]">
            <thead><tr><th className="w-8" /><th>Keyword</th><th>Page</th><th>Type</th></tr></thead>
            <tbody>{list.map((k) => (
              <tr key={k.key}>
                <td><input type="checkbox" name="pick" value={k.key} defaultChecked={key === now || key === months.find((m) => m > now)} aria-label={`Add ${k.keyword}`} /></td>
                <td className="break-words"><b>{k.keyword}</b></td>
                <td className="break-words">{k.title ?? ''}</td>
                <td className="sm whitespace-nowrap">{typeCell(k)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </details>
      ))}
      <div><button className="btn btn-primary btn-sm">Add ticked to the plan</button></div>
    </form>
  )
}
