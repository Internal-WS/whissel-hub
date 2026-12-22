import { seoClient, clientItems } from '@/lib/seoData'
import { HUB_BASE, PLAN_OPEN, statusLabel, typesFor, addMonths, thisMonth, toPeriod, monthLabel, itemName, typeOne, cap, normKw, type Hub } from '@/lib/seo'
import { MonthStep } from '@/components/seo'
import { planMonth } from '@/actions/work'
import { PlanForm } from '@/components/PlanForm'
import { requirePage, hubPage, can, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { redirect } from 'next/navigation'
import { WriterPanel } from '@/components/WriterPanel'

// add a month's keywords (SEO) or creative (Marketing) in one go (Content calendar: Edit), and, for SEO, approve them for
// Claude to write (Content calendar: Sign off)
export async function Plan({ hub, slug, month }: { hub: Hub; slug: string; month?: string }) {
  const me = await requirePage(hubPage(hub, 'calendar'))
  const plans = can(me, hubPage(hub, 'calendar'), 'edit'), approves = hub === 'seo' && can(me, 'calendar', 'signoff')
  if (!plans && !approves) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const client = await seoClient(slug), m = toPeriod(month) ?? addMonths(thisMonth(), 1)
  const all = await clientItems(client.id, hub)
  const carry = all.filter((i) => i.period && i.period < m && PLAN_OPEN.includes(i.status)).sort((a, b) => String(a.period).localeCompare(String(b.period)))
  const used = Object.fromEntries(all.filter((i) => i.keyword).map((i) => [normKw(i.keyword), monthLabel(i.period)]))
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="m-0 text-[32px]">Plan {monthLabel(m)}</h2><MonthStep month={m} href={(x) => `${HUB_BASE[hub]}/clients/${slug}/plan?m=${x.slice(0, 7)}`} /></div>
      {plans && <PlanForm key={m} action={planMonth.bind(null, client.id, hub)} hub={hub} month={m} monthName={monthLabel(m)} used={used}
        carry={carry.map((i) => ({ id: i.id, kind: i.kind, name: itemName(i), note: `${cap(typeOne(client, i.kind))} · ${monthLabel(i.period)} · ${statusLabel(i.status, i.kind)}` }))}
        boxes={typesFor(client, hub).map((t) => ({ kind: t.kind, label: t.label, target: t.target, have: all.filter((i) => i.kind === t.kind && i.period === m).map((i) => ({ id: i.id, name: itemName(i), status: i.status })) }))} />}
      {hub === 'seo' && <WriterPanel client={client} month={m} canApprove={approves} />}
    </>
  )
}
