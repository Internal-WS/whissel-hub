import Link from 'next/link'
import { and, asc, eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { addMonths, mParam, thisMonth, toPeriod, typesFor } from '@/lib/seo'
import { MonthStep } from '@/components/seo'
import { requirePage, can, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { PageHead } from '@/components/PageHead'
import { AutoSubmit } from '@/components/Buttons'
import { MonthSheet } from '@/views/MonthSheet'
import { PlanBoard } from '@/views/PlanBoard'
import { hiddenIds, notHidden } from '@/lib/hidden'

// Plan (SEO header): pick a client, a tab per deliverable type, and the same month view as the client's type tabs
// (src/views/MonthSheet.tsx). Content calendar: Edit or Sign off.
export async function PlanSheet({ sp }: { sp: { c?: string; t?: string; q?: string; s?: string; m?: string; open?: string; by?: string; done?: string } }) {
  const me = await requirePage('calendar')
  if (!can(me, 'calendar', 'edit') && !can(me, 'calendar', 'signoff')) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const list = (await db.select({ id: clients.id, name: clients.name, slug: clients.slug, contentTypes: clients.contentTypes })
    .from(clients).where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()))).orderBy(asc(clients.name)))
    .filter((c) => typesFor(c, 'seo').length)
  const c = list.find((x) => x.slug === sp.c)
  const types = c ? typesFor(c, 'seo') : []
  const t = types.find((x) => x.kind === sp.t) ?? types[0]
  const href = (kind?: string) => `/seo/plan?${new URLSearchParams({ c: c?.slug ?? '', ...(kind && kind !== types[0]?.kind ? { t: kind } : {}) })}`

  // the board always opens on next month: that's the one being planned
  const next = addMonths(thisMonth(), 1), month = toPeriod(sp.m) ?? next
  const by = sp.by === 'type' ? 'type' : 'month'
  const q = (x: string, b: string = by) => `/seo/plan?${new URLSearchParams({ ...(x !== next ? { m: mParam(x) } : {}), ...(b === 'type' ? { by: 'type' } : {}) })}`
  const head = (
    <PageHead label={c ? 'Plan' : undefined} title={c ? c.name : 'Plan'}>
      {!c && <MonthStep month={month} href={(x) => q(x)} />}
      <form method="get" action="/seo/plan">
        <AutoSubmit><select name="c" defaultValue={c?.slug ?? ''} aria-label="Client" className="min-h-0 py-1.5 text-[13px]">
          <option value="">Choose a client…</option>
          {list.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
        </select></AutoSubmit>
        <noscript><button className="btn btn-sm">Show</button></noscript>
      </form>
      {c && <Link href="/seo/plan" className="btn btn-sm btn-ghost">All clients</Link>}
      {c && <Link href={`/seo/plan/strategy?c=${c.slug}`} className="btn btn-sm btn-primary">View strategy</Link>}
    </PageHead>
  )
  if (!c || !t) return (<>{head}<PlanBoard month={month} by={by} link={(b) => q(month, b)} /></>)

  return (
    <>
      {head}
      <nav className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-[#141414] px-3 py-2.5" aria-label="Deliverable types">
        <div className="chips gap-2">{types.map((x) => (
          <Link key={x.kind} href={href(x.kind)} aria-current={x.kind === t.kind ? 'page' : undefined}>{x.label}</Link>
        ))}</div>
      </nav>
      <MonthSheet me={me} client={c} kind={t.kind} here={href(t.kind)} sp={sp} />
    </>
  )
}
