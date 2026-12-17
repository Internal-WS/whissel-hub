import Link from 'next/link'
import { clientOverview, performance } from '@/lib/data'
import { compact, money, pct } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { PageHead } from '@/components/PageHead'
import { Change } from '@/components/Stat'
import { RowLink } from '@/components/Buttons'
import { ServicePills } from '@/components/Pills'
import { requirePage } from '@/lib/perm'

export default async function Analytics() {
  await requirePage('analytics')
  const [rows, perf] = await Promise.all([clientOverview(), performance(28)])
  const dash = <span className="sm">—</span>
  const total = (f: (id: string) => number | null | undefined) => rows.reduce((a, r) => a + (Number(f(r.c.id)) || 0), 0)
  return (
    <>
      <PageHead title="Analytics" />
      <div className="panel overflow-x-auto p-1.5">
        <table className="table">
          <thead><tr><th>Client</th><th>Services</th><th className="num">Google clicks</th><th className="num">Visits from search</th><th className="num">Leads from search</th><th className="num">AI visibility</th><th className="num">Ad spend</th><th className="num">Ads running</th><th className="num">Ad conversions</th><th className="num">Cost per lead</th></tr></thead>
          <tbody>
            {rows.map((r) => { const S = perf.seo.get(r.c.id), A = perf.ads.get(r.c.id), running = r.running.reduce((a, x) => a + x.n, 0)
              return (
                <RowLink key={r.c.id} href={`/agency/clients/${r.c.slug}`}>
                  <td><div className="flex items-center gap-3"><ClientLogo client={r.c} size={30} /><Link href={`/agency/clients/${r.c.slug}`} className="font-bold no-underline hover:underline">{r.c.name}</Link></div></td>
                  <td><ServicePills services={[r.seo.length ? 'seo' : '', r.mkt.length ? 'marketing' : ''].filter(Boolean)} /></td>
                  <td className="num">{S?.clicks != null ? <>{compact(S.clicks)}<Change value={pct(S.clicks, S.clicksPrev)} /></> : dash}</td>
                  <td className="num">{S?.sessions != null ? <>{compact(S.sessions)}<Change value={pct(S.sessions, S.sessionsPrev)} /></> : dash}</td>
                  <td className="num">{S?.leads != null ? <>{compact(S.leads)}<Change value={pct(S.leads, S.leadsPrev)} /></> : dash}</td>
                  <td className="num">{S?.ai != null ? <>{S.ai.toFixed(1)}%<Change value={S.aiPrev != null ? S.ai - S.aiPrev : null} unit="" digits={1} /></> : dash}</td>
                  <td className="num">{A?.spend != null ? <>{money(A.spend, A.currency)}<Change value={pct(A.spend, A.spendPrev)} /></> : dash}</td>
                  <td className="num">{A ? running : dash}</td>
                  <td className="num">{A?.conversions != null ? compact(A.conversions) : dash}</td>
                  <td className="num">{A?.spend && A.conversions ? money(A.spend / A.conversions, A.currency) : dash}</td>
                </RowLink>
              ) })}
          </tbody>
          <tfoot><tr className="[&_td]:border-t-2 [&_td]:border-line [&_td]:px-3.5 [&_td]:py-3 [&_td]:font-bold">
            <td colSpan={2}>All {rows.length} clients</td>
            <td className="num">{compact(total((id) => perf.seo.get(id)?.clicks))}</td><td className="num">{compact(total((id) => perf.seo.get(id)?.sessions))}</td><td className="num">{compact(total((id) => perf.seo.get(id)?.leads))}</td><td />
            <td className="num">{money(total((id) => perf.ads.get(id)?.spend))}</td><td className="num">{rows.reduce((a, r) => a + r.running.reduce((b, x) => b + x.n, 0), 0)}</td><td className="num">{compact(total((id) => perf.ads.get(id)?.conversions))}</td><td />
          </tr></tfoot>
        </table>
      </div>
      <p className="sm mt-2">Last 28 days against the 28 days before. SEO numbers come from Search Console, Google Analytics and AIclicks; ad numbers from Google Ads, Meta and TikTok.</p>
    </>
  )
}
