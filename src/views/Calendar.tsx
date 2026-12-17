import Link from 'next/link'
import { seoClient, clientItems } from '@/lib/seoData'
import { HUB_BASE, LIVE, KIND_PATH, typesFor, thisMonth, toPeriod, dayOf, itemName, itemHref, typeOne, cap, mParam, type Hub } from '@/lib/seo'
import { MonthStep, IndexPill, Ext } from '@/components/seo'
import { MonthCalendar, Chip, CalLegend } from '@/components/Calendar'
import { Submit } from '@/components/Buttons'
import { spreadAction } from '@/actions/work'
import { requirePage, can, hubPage } from '@/lib/perm'

// a client's deliverables (SEO) or creative (Marketing) on a month calendar, plus what went live lately
export async function CalendarView({ hub, slug, sp }: { hub: Hub; slug: string; sp: { m?: string; k?: string } }) {
  const me = await requirePage(hubPage(hub, 'calendar')), dates = can(me, hubPage(hub, 'publishing'), 'edit')
  const client = await seoClient(slug), m = toPeriod(sp.m) ?? thisMonth(), types = typesFor(client, hub)
  const kf = types.some((t) => t.kind === sp.k) ? sp.k! : ''
  const all = await clientItems(client.id, hub), items = kf ? all.filter((i) => i.kind === kf) : all
  const cbase = `${HUB_BASE[hub]}/clients/${slug}`, base = `${cbase}/${hub === 'seo' ? 'deliverables' : 'creative'}`, seo = hub === 'seo'
  const link = (mm: string, k = kf) => { const p = new URLSearchParams(); if (mm !== thisMonth()) p.set('m', mParam(mm)); if (k) p.set('k', k); return `${base}${p.size ? `?${p}` : ''}` }
  const inMonth = items.filter((i) => i.period === m || (dayOf(i) ?? '').slice(0, 7) === m.slice(0, 7))
  const undated = inMonth.filter((i) => !dayOf(i))
  const live = all.filter((i) => LIVE.includes(i.status)).sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))
  const short = (k: string) => types.find((t) => t.kind === k)?.short ?? k
  return (
    <>
      <div className="stats grid-cols-2 md:grid-cols-4">
        {types.map((t) => { const rs = all.filter((i) => i.kind === t.kind), l = rs.filter((i) => LIVE.includes(i.status)).length, wip = rs.filter((i) => !LIVE.includes(i.status) && i.status !== 'planned').length
          return <Link key={t.kind} href={`${cbase}/${KIND_PATH[t.kind]}`} className="stat"><span>{t.label}</span><b>{rs.length}</b><small>{l} live · {wip} in progress · {t.target} a month</small></Link> })}
      </div>
      <section className="panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0">Calendar</h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <nav className="chips" aria-label="Type"><Link href={link(m, '')} aria-current={kf ? undefined : 'page'}>All</Link>{types.map((t) => <Link key={t.kind} href={link(m, t.kind)} aria-current={kf === t.kind ? 'page' : undefined}>{t.label}</Link>)}</nav>
            <MonthStep month={m} href={(x) => link(x)} />
          </div>
        </div>
        <div className="grid gap-4 xl:grid-cols-[1fr_260px]">
          <MonthCalendar month={m} items={inMonth} chip={(i) => <Chip i={i} short={short(i.kind)} />} />
          <aside className="content-start rounded-lg bg-[#1b1b1b] p-3">
            <div className="boxh">No date yet ({undated.length})</div>
            {undated.map((i) => <Chip key={i.id} i={i} short={short(i.kind)} />)}
            {!undated.length && <p className="sm">Everything this month has a date.</p>}
            {dates && undated.length > 0 && <form action={spreadAction.bind(null, undated.map((i) => i.id), m, link(m))} className="mt-2"><Submit className="btn btn-sm w-full">Spread these across the month</Submit></form>}
            <CalLegend />
          </aside>
        </div>
      </section>
      <section className="panel mt-4">
        <h2>Recently published</h2>
        {live.length ? <table className="table"><thead><tr><th>{seo ? 'Page' : 'Creative'}</th><th>Type</th>{seo && <th>Indexing</th>}<th>Link</th></tr></thead><tbody>
          {live.slice(0, 12).map((i) => <tr key={i.id}><td><Link href={itemHref(i)} className="font-semibold no-underline hover:underline">{itemName(i)}</Link></td><td className="whitespace-nowrap text-muted">{cap(typeOne(client, i.kind))}</td>{seo && <td>{i.kind === 'gbp' ? <span className="sm">—</span> : <IndexPill status={i.indexStatus} />}</td>}<td>{i.kind === 'gbp' ? <span className="sm">On Google</span> : <Ext url={i.liveUrl} />}</td></tr>)}
        </tbody></table> : <p className="text-muted">Nothing live yet.</p>}
        {live.length > 12 && <p className="sm mt-2">Showing the latest 12 of {live.length}.</p>}
      </section>
    </>
  )
}
