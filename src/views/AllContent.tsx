import Link from 'next/link'
import { seoClient, clientItems } from '@/lib/seoData'
import { HUB_BASE, KIND_PATH, LIVE, STATUSES, statusLabel, typesFor, thisMonth, monthLabel, dayOf, itemName, itemHref, type Hub } from '@/lib/seo'
import { shortDay } from '@/lib/format'
import { StatusPill, IndexPill, Ext } from '@/components/seo'
import { requirePage, can, hubPage, itemPage } from '@/lib/perm'

const SHOW = 25

// all of a client's deliverables, one section per content type (this month first, then upcoming, then past, then no month)
export async function AllContent({ hub, slug, sp }: { hub: Hub; slug: string; sp: { q?: string; m?: string; s?: string } }) {
  const { q = '', m = '', s = '' } = sp
  const me = await requirePage(hubPage(hub, 'calendar'))
  const client = await seoClient(slug), base = `${HUB_BASE[hub]}/clients/${slug}`
  const types = typesFor(client, hub).filter((t) => can(me, hubPage(hub, itemPage(t.kind))))
  const kinds = types.map((t) => t.kind)
  const all = (await clientItems(client.id, hub)).filter((i) => kinds.includes(i.kind)), fq = q.toLowerCase()
  const rows = all.filter((i) => (!m || (m === 'backlog' ? !i.period : i.period?.slice(0, 7) === m)) && (!s || i.status === s) && (!fq || [i.keyword, i.title, i.body, i.liveUrl].join(' ').toLowerCase().includes(fq)))
  const now = thisMonth(), filtered = !!(q || m || s)
  const rank = (p: string) => (!p ? [3, ''] : p === now ? [0, ''] : p > now ? [1, p] : [2, String(9e12 - Date.parse(p))]) as [number, string]
  const order = (a: typeof all[number], b: typeof all[number]) => { const x = rank(a.period ?? ''), y = rank(b.period ?? '')
    return x[0] - y[0] || x[1].localeCompare(y[1]) || String(dayOf(a) ?? '9999').localeCompare(String(dayOf(b) ?? '9999')) || (a.slot ?? 0) - (b.slot ?? 0) }
  const months = [...new Set(all.map((i) => i.period ?? ''))].sort().reverse()
  return (
    <>
      <form className="mb-2 flex flex-wrap items-center gap-2.5" method="get">
        <input name="q" type="search" defaultValue={q} placeholder="Search all content" aria-label="Search" className="w-auto min-w-64 flex-1" />
        <select name="m" defaultValue={m} aria-label="Month" className="w-auto"><option value="">All months</option>{months.map((p) => <option key={p} value={p ? p.slice(0, 7) : 'backlog'}>{monthLabel(p)}</option>)}</select>
        <select name="s" defaultValue={s} aria-label="Status" className="w-auto"><option value="">All statuses</option>{STATUSES.filter((x) => hub === 'seo' || (x !== 'peer_qa' && x !== 'final_qa')).map((x) => <option key={x} value={x}>{statusLabel(x)}</option>)}</select>
        <button className="btn">Filter</button>
      </form>
      <p className="sm mb-4">{rows.length} of {all.length}{filtered && <> · <Link href={`${base}/deliverables`} className="text-orange-soft">Clear filters</Link></>}</p>
      {!types.length && <p className="panel text-center text-muted">No content types to show.</p>}
      <div className="grid gap-3">
        {types.map((t) => {
          const list = rows.filter((i) => i.kind === t.kind).sort(order), total = all.filter((i) => i.kind === t.kind).length
          const gbp = t.kind === 'gbp', idx = hub === 'seo' && !gbp, path = `${base}/${KIND_PATH[t.kind]}`
          return (
            <details key={t.kind} open={list.length > 0} className="panel p-0 [&[open]>summary]:border-b [&[open]>summary]:border-line">
              <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5">
                <b className="font-display text-[22px] font-normal">{t.label}</b><span className="pill">{filtered ? `${list.length} of ${total}` : total}</span>
                <span className="sm ml-auto">{list.filter((i) => LIVE.includes(i.status)).length} live{t.target ? ` · ${t.target} a month` : ''}</span>
              </summary>
              {list.length ? <div className="overflow-x-auto p-1.5"><table className="table">
                <thead><tr><th>{gbp ? 'Post' : hub === 'seo' ? 'Keyword / page' : 'Name'}</th><th>Month</th><th>Date</th><th>Status</th>{idx && <th>Indexing</th>}<th>{gbp ? 'Links to' : 'Live URL'}</th></tr></thead>
                <tbody>{list.slice(0, SHOW).map((i) => (
                  <tr key={i.id}>
                    <td className="max-w-md"><Link href={itemHref(i)} className="font-semibold no-underline hover:underline">{itemName(i)}</Link>
                      {gbp ? <div className="sm truncate">{i.body}</div> : i.title && i.title !== i.keyword && <div className="sm truncate">{i.title}</div>}</td>
                    <td className="whitespace-nowrap text-muted">{monthLabel(i.period)}</td>
                    <td className="whitespace-nowrap text-muted">{dayOf(i) ? shortDay(dayOf(i)) : '—'}</td>
                    <td><StatusPill status={i.status} kind={i.kind} /></td>
                    {idx && <td><IndexPill status={i.indexStatus} /></td>}
                    <td className="max-w-64">{gbp ? <Ext url={i.linkedUrl} /> : <Ext url={i.liveUrl} />}</td>
                  </tr>))}</tbody>
              </table></div> : <p className="px-5 py-4 text-muted">{total ? 'Nothing matches these filters.' : `No ${t.label.toLowerCase()} yet.`}</p>}
              {list.length > SHOW && <p className="sm px-5 pb-4">Showing {SHOW} of {list.length}. <Link href={`${path}${filtered ? `?${new URLSearchParams(Object.entries({ q, m, s }).filter(([, v]) => v))}` : ''}`} className="text-orange-soft">See all {t.label.toLowerCase()} →</Link></p>}
            </details>
          )
        })}
      </div>
    </>
  )
}
