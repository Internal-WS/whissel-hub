import Link from 'next/link'
import { seoClient, clientItems } from '@/lib/seoData'
import { adPerformance, runningAds } from '@/lib/adsData'
import { money, compact, PLAT } from '@/lib/format'
import { MQA, addMonths, thisMonth, monthLabel, itemName, itemHref, typeOne, cap } from '@/lib/seo'
import { SpendBars, AdThumb } from '@/components/ads'
import { LeadsPanel } from '@/components/LeadsPanel'
import { requirePage, isSuperAdmin } from '@/lib/perm'

export default async function MarketingOverview({ params }: { params: Promise<{ slug: string }> }) {
  const me = await requirePage('marketing')
  const { slug } = await params
  const client = await seoClient(slug), base = `/marketing/clients/${slug}`
  const [perf, items, { ads }] = await Promise.all([adPerformance(28, client.id), clientItems(client.id, 'marketing'), runningAds(client.id)])
  const A = perf.get(client.id), n = (l: string[]) => items.filter((i) => l.includes(i.status)).length
  const waiting = items.filter((i) => i.status === 'client_review')
  const top = [...ads].sort((a, b) => b.spend - a.spend).slice(0, 4), cur = A?.currency ?? 'CAD'
  const lastMonth = addMonths(thisMonth(), -1)
  const stages: [string, number][] = [['Planned', n(['planned'])], ['Creating', n(['drafting', 'qa_failed', 'changes_requested'])], [MQA, n(['internal_qa'])], ['With client', n(['client_review'])], ['Approved', n(['approved', 'scheduled'])], ['Live', n(['published', 'optimized'])]]
  return (
    <>
      {A ? (
        <div className="stats grid-cols-2 lg:grid-cols-4">
          <div className="stat"><span>Ads running</span><b>{A.activeAds}</b><small>{Object.entries(A.platforms).filter(([, p]) => p.activeAds || p.spend).map(([k]) => PLAT[k]).join(' · ') || '—'}</small></div>
          <div className="stat"><span>Spend · 28 days</span><b>{money(A.spend, cur)}</b><small>{money(A.avgDaily7, cur)} a day lately</small></div>
          <div className="stat"><span>{A.roas != null ? 'Return on ad spend' : 'Cost per lead'}</span><b>{A.roas != null ? `${A.roas.toFixed(2)}×` : A.cpa != null ? money(A.cpa, cur) : '—'}</b><small>{compact(A.conversions)} {A.roas != null ? 'conversions' : 'leads'}</small></div>
          <div className="stat"><span>Clicks · 28 days</span><b>{compact(A.clicks)}</b><small>{A.impressions ? `${((A.clicks / A.impressions) * 100).toFixed(2)}% click rate` : '—'}</small></div>
        </div>
      ) : <p className="panel mb-4 text-muted">No ad numbers yet.{isSuperAdmin(me) && <> Link {client.name}’s ad accounts in <Link href={`/agency/clients/${slug}/settings`} className="text-orange-soft">Settings</Link>.</>}</p>}
      {waiting.length > 0 && (
        <section className="panel mb-4 border-blue/40">
          <h2>With the client ({waiting.length})</h2>
          <ul className="grid gap-1">{waiting.map((i) => <li key={i.id}><Link href={itemHref(i)} className="flex justify-between gap-3 rounded-md px-2 py-1.5 no-underline hover:bg-panel-2"><b>{itemName(i)}</b><span className="text-sm text-muted">{cap(typeOne(client, i.kind))}</span></Link></li>)}</ul>
        </section>
      )}
      {client.leadsEnabled && <div className="mb-4"><LeadsPanel clientId={client.id} href={`${base}/leads`} /></div>}
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="grid content-start gap-4">
          {A && A.daily.length > 0 && <section className="panel"><div className="mb-3 flex justify-between gap-3"><h2 className="m-0">Daily spend</h2><span className="sm">last 28 days · {money(A.spend, cur)}</span></div><SpendBars daily={A.daily} currency={cur} height={90} /></section>}
          {top.length > 0 && (
            <section className="panel">
              <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Top ads right now</h2><Link href={`${base}/running`} className="btn btn-sm">All ads →</Link></div>
              <ul className="grid gap-2">{top.map((a, k) => (
                <li key={k} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-4 rounded-lg bg-[#1b1b1b] px-3 py-2">
                  <div className="flex min-w-0 items-center gap-3"><AdThumb thumb={a.thumb} platform={a.platform} /><div className="grid min-w-0"><b className="truncate text-sm">{a.name}</b><span className="text-xs text-muted">{PLAT[a.platform]}</span></div></div>
                  {[[money(a.spend, cur), 'spend'], [compact(a.clicks), 'clicks'], [compact(a.conversions), 'conv.']].map(([v, l]) => <div key={l} className="text-right"><b className="text-sm">{v}</b><div className="text-[11px] text-muted">{l}</div></div>)}
                </li>))}</ul>
            </section>
          )}
        </div>
        <div className="grid content-start gap-4">
          <section className="panel">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="m-0">Creative</h2><Link href={`/marketing/qa?c=${slug}&m=all`} className="btn btn-sm">{MQA} →</Link></div>
            <div className="grid grid-cols-3 gap-2">{stages.map(([l, c]) => <Link key={l} href={`${base}/creative`} className="grid rounded-lg bg-[#1b1b1b] px-3 py-2.5 no-underline hover:ring-1 hover:ring-orange"><b className="font-display text-3xl leading-none font-normal">{c}</b><span className="mt-1 truncate text-xs text-muted">{l}</span></Link>)}</div>
          </section>
          <Link href={`${base}/report?m=${lastMonth.slice(0, 7)}`} className="panel grid gap-1 no-underline hover:ring-1 hover:ring-orange"><b className="font-display text-[22px] font-normal">{monthLabel(lastMonth)} report</b><span className="sm">Facebook Ads, Google Ads and Google Analytics for the month →</span></Link>
        </div>
      </div>
    </>
  )
}
