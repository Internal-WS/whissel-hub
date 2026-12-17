import Link from 'next/link'
import { notFound } from 'next/navigation'
import { seoClient, clientItems } from '@/lib/seoData'
import { HUB_BASE, LIVE, PATH_KIND, STATUSES, statusLabel, typesFor, thisMonth, addMonths, monthLabel, dayOf, itemName, itemHref, type Hub } from '@/lib/seo'
import { shortDay } from '@/lib/format'
import { StatusPill, IndexPill, Ext } from '@/components/seo'
import { requirePage, can, hubPage, itemPage } from '@/lib/perm'

// every deliverable of one type for a client, by month
export async function TypeList({ hub, slug, type, sp }: { hub: Hub; slug: string; type: string; sp: { q?: string; m?: string; s?: string } }) {
  const { q = '', m = '', s = '' } = sp
  const kind = PATH_KIND[type]
  if (!kind) notFound()
  const page = hubPage(hub, itemPage(kind)), me = await requirePage(page)
  const client = await seoClient(slug), base = `${HUB_BASE[hub]}/clients/${slug}`
  const t = typesFor(client, hub).find((x) => x.kind === kind)
  if (!t) notFound()
  const all = (await clientItems(client.id, hub)).filter((i) => i.kind === kind), fq = q.toLowerCase(), idx = hub === 'seo' && kind !== 'gbp'
  const rows = all.filter((i) => (!m || (m === 'backlog' ? !i.period : i.period?.slice(0, 7) === m)) && (!s || i.status === s) && (!fq || [i.keyword, i.title, i.body, i.liveUrl].join(' ').toLowerCase().includes(fq)))
  const gbp = kind === 'gbp', now = thisMonth(), next = addMonths(now, 1)
  // this month first, then upcoming months (nearest first), then past months (latest first), then the backlog
  const rank = (p: string) => (!p ? [3, ''] : p === now ? [0, ''] : p > now ? [1, p] : [2, String(9e12 - Date.parse(p))]) as [number, string]
  const months = [...new Set(rows.map((i) => i.period ?? ''))].sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1].localeCompare(y[1]) })
  const filtered = !!(q || m || s)
  return (
    <>
      <form className="mb-2 flex flex-wrap items-center gap-2.5" method="get">
        <input name="q" type="search" defaultValue={q} placeholder={`Search ${t.label.toLowerCase()}`} aria-label="Search" className="w-auto min-w-64 flex-1" />
        <select name="m" defaultValue={m} aria-label="Month" className="w-auto"><option value="">All months</option>{[...new Set(all.map((i) => i.period ?? ''))].sort().reverse().map((p) => <option key={p} value={p ? p.slice(0, 7) : 'backlog'}>{monthLabel(p)}</option>)}</select>
        <select name="s" defaultValue={s} aria-label="Status" className="w-auto"><option value="">All statuses</option>{STATUSES.filter((x) => hub === 'seo' || (x !== 'peer_qa' && x !== 'final_qa')).map((x) => <option key={x} value={x}>{statusLabel(x, kind)}</option>)}</select>
        <button className="btn">Filter</button>
        {can(me, page, 'edit') && <Link href={`${base}/${type}/new`} className="btn btn-primary">+ Add {t.one}</Link>}
      </form>
      <p className="sm mb-4">{rows.length} of {all.length}{filtered && <> · <Link href={`${base}/${type}`} className="text-orange-soft">Clear filters</Link></>}</p>
      {!rows.length && <p className="panel text-center text-muted">{all.length ? 'Nothing matches these filters.' : `No ${t.label.toLowerCase()} yet.`}</p>}
      <div className="grid gap-3">
        {months.map((p) => {
          const list = rows.filter((i) => (i.period ?? '') === p).sort((a, b) => String(dayOf(a) ?? '9999').localeCompare(String(dayOf(b) ?? '9999')) || (a.slot ?? 0) - (b.slot ?? 0))
          return (
            <details key={p} open={filtered || p === now || p === next} className="panel p-0 [&[open]>summary]:border-b [&[open]>summary]:border-line">
              <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5"><b className="font-display text-[22px] font-normal">{monthLabel(p)}</b><span className="pill">{list.length}</span><span className="sm ml-auto">{list.filter((i) => LIVE.includes(i.status)).length} live{p && t.target ? ` · ${t.target} a month` : ''}</span></summary>
              <div className="overflow-x-auto p-1.5"><table className="table">
                <thead><tr><th>{gbp ? 'Post' : hub === 'seo' ? 'Keyword / page' : 'Name'}</th><th>Date</th><th>Status</th>{idx && <th>Indexing</th>}<th>{gbp ? 'Links to' : 'Live URL'}</th></tr></thead>
                <tbody>{list.map((i) => (
                  <tr key={i.id}>
                    <td className="max-w-md"><Link href={itemHref(i)} className="font-semibold no-underline hover:underline">{itemName(i)}</Link>
                      {gbp ? <div className="sm truncate">{i.body}</div> : i.title && i.title !== i.keyword && <div className="sm truncate">{i.title}</div>}</td>
                    <td className="whitespace-nowrap text-muted">{dayOf(i) ? shortDay(dayOf(i)) : '—'}</td>
                    <td><StatusPill status={i.status} kind={i.kind} /></td>
                    {idx && <td><IndexPill status={i.indexStatus} /></td>}
                    <td className="max-w-64">{gbp ? <Ext url={i.linkedUrl} /> : <Ext url={i.liveUrl} />}</td>
                  </tr>))}</tbody>
              </table></div>
            </details>
          )
        })}
      </div>
    </>
  )
}
