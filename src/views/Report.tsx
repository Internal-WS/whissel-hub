import { and, eq, gte, lt } from 'drizzle-orm'
import { db } from '@/db'
import { adMetricsDaily, reportMonthly, type ReportData } from '@/db/schema'
import { seoClient } from '@/lib/seoData'
import { compact, money } from '@/lib/format'
import { addMonths, thisMonth, toPeriod, monthLabel } from '@/lib/seo'
import { ClientLogo } from '@/components/ClientLogo'
import { MonthStep } from '@/components/seo'
import { Lines, Bars } from '@/components/ReportCharts'
import { PrintButton } from '@/components/PrintButton'

type Row = Record<string, string | number | null>
const num = (v: unknown, dp = 0) => (v == null || !isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-CA', { maximumFractionDigits: dp, minimumFractionDigits: dp }))
const cash = (v: unknown, dp = 2) => (v == null || !isFinite(Number(v)) ? '—' : money(Number(v), 'CAD', dp))
const pctf = (v: unknown) => (v == null || !isFinite(Number(v)) ? '—' : `${Number(v).toFixed(2)}%`)
const dur = (s: unknown) => { const n = Math.round(Number(s) || 0); return `${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor((n % 3600) / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }

// the monthly marketing report: Facebook Ads, Google Ads and Google Analytics, from the syncs
export async function ReportView({ slug, month, base, portal }: { slug: string; month?: string; base: string; portal?: boolean }) {
  const client = await seoClient(slug), m = toPeriod(month) ?? addMonths(thisMonth(), -1), e = addMonths(m, 1)
  const [sources, daily] = await Promise.all([
    db.select().from(reportMonthly).where(and(eq(reportMonthly.clientId, client.id), eq(reportMonthly.month, m))),
    db.select().from(adMetricsDaily).where(and(eq(adMetricsDaily.clientId, client.id), gte(adMetricsDaily.day, m), lt(adMetricsDaily.day, e))).orderBy(adMetricsDaily.day),
  ])
  const S = Object.fromEntries(sources.map((s) => [s.source, s.data])) as Record<string, ReportData>
  const md = daily.filter((d) => d.platform === 'meta'), gd = daily.filter((d) => d.platform === 'google')
  const sum = (l: typeof daily, f: (d: (typeof daily)[number]) => number) => l.reduce((a, d) => a + (Number(f(d)) || 0), 0)
  const M = S.meta?.kpis, G = S.google?.kpis, A = S.ga4?.kpis
  const gCost = G?.cost ?? sum(gd, (d) => d.spend), gVal = G?.value ?? sum(gd, (d) => d.conversionValue), gConv = G?.conversions ?? sum(gd, (d) => d.conversions)
  const users = S.ga4?.daily?.total_users ?? [], kev = S.ga4?.daily?.key_events ?? [], ch = S.ga4?.channels ?? [], chTotal = ch.reduce((a, c) => a + c[1], 0)
  const tile = (label: string, value: string, src: string) => <div className="rounded-lg bg-[#1b1b1b] px-4 py-3"><div className="text-[12px] font-medium text-orange">{src}</div><div className="mt-1 text-xs text-muted">{label}</div><b className="font-display text-[30px] leading-tight font-normal">{value}</b></div>
  const has = { meta: !!(M || md.length), google: !!(G || gd.length), ga4: !!(A || users.length) }
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><MonthStep month={m} href={(x) => `${base}?m=${x.slice(0, 7)}`} max={thisMonth()} /><PrintButton /></div>
      <div className="flex items-center gap-3"><ClientLogo client={client} size={44} /><div><b className="text-lg">{client.name}</b><div className="sm">{monthLabel(m)} · Marketing report</div></div></div>
      {has.meta && (
        <section className="panel grid gap-4">
          <h2 className="m-0">Facebook Ads</h2>
          <Lines series={[{ name: 'Clicks', values: md.map((d) => d.clicks) }, { name: 'Landing page views', values: md.map((d) => d.landingPageViews) }]} days={md.map((d) => d.day)} />
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            {tile('Amount spent', cash(M?.spend ?? sum(md, (d) => d.spend)), 'Meta Ads')}{tile('Purchases', M?.purchases ? num(M.purchases) : '—', 'Meta Ads')}{tile('Impressions', compact(Number(M?.impressions ?? sum(md, (d) => d.impressions))), 'Meta Ads')}
            {tile('Unique CTR', pctf(M?.unique_ctr), 'Meta Ads')}{tile('Average CPM', cash(M?.cpm), 'Meta Ads')}{tile('Landing page views', num(M?.lpv ?? sum(md, (d) => d.landingPageViews)), 'Meta Ads')}
          </div>
          <Table rows={(S.meta?.ads ?? []) as Row[]} cols={[['Ad', (a) => <b>{a.name}</b>], ['Clicks', (a) => num(a.clicks), 1], ['Impressions', (a) => num(a.impressions), 1], ['Avg CPC', (a) => cash(a.cpc), 1], ['CTR', (a) => pctf(a.ctr), 1], ['Landing page views', (a) => num(a.lpv), 1], ['Purchases', (a) => (a.purchases ? num(a.purchases) : '—'), 1]]} />
        </section>
      )}
      {has.google && (
        <section className="panel grid gap-4">
          <h2 className="m-0">Google Ads</h2>
          {Number(gVal) > 0 ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div><div className="boxh">Cost and conversion value</div><Lines isMoney series={[{ name: 'Cost', values: gd.map((d) => d.spend) }, { name: 'Conversion value', values: gd.map((d) => d.conversionValue) }]} days={gd.map((d) => d.day)} /></div>
              <div><div className="boxh flex justify-between"><span>Return on ad spend</span><b className="text-ink">{(Number(gVal) / Number(gCost || 1)).toFixed(2)}</b></div><Lines series={[{ name: 'ROAS', values: gd.map((d) => (d.spend ? d.conversionValue / d.spend : 0)) }]} days={gd.map((d) => d.day)} /></div>
            </div>
          ) : <div><div className="boxh">Cost per day</div><Lines isMoney series={[{ name: 'Cost', values: gd.map((d) => d.spend) }]} days={gd.map((d) => d.day)} height={170} /></div>}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {tile('Cost', cash(gCost), 'Google Ads')}{tile('Conversion value', cash(gVal), 'Google Ads')}{tile('Conversions', num(gConv, 2), 'Google Ads')}{tile('Cost per conversion', cash(Number(gConv) ? Number(gCost) / Number(gConv) : null), 'Google Ads')}{tile('Calls', num(G?.calls ?? sum(gd, (d) => d.calls)), 'Google Ads')}
          </div>
          <Table rows={(S.google?.ads ?? []) as Row[]} cols={[['Ad', (a) => <><b>{a.name}</b>{a.line2 && <div className="sm">{a.line2}</div>}</>], ['Avg CPC', (a) => cash(a.cpc), 1], ['Clicks', (a) => num(a.clicks), 1], ['Conversions', (a) => num(a.conversions, 2), 1], ['Conv. rate', (a) => pctf(a.conv_rate), 1], ['Cost', (a) => cash(a.cost), 1], ['Cost / conv.', (a) => cash(a.cost_per_conv), 1], ['Conv. value', (a) => cash(a.value), 1]]} />
        </section>
      )}
      {has.ga4 && (
        <section className="panel grid gap-4">
          <h2 className="m-0">Google Analytics 4</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="grid grid-cols-2 gap-4"><Bars name="Total users" values={users.map((p) => p[1])} days={users.map((p) => p[0])} /><Bars name="Key events" values={kev.map((p) => p[1])} days={kev.map((p) => p[0])} color={1} /></div>
            <div><div className="boxh flex justify-between"><span>Total users by channel</span><b className="text-ink">{num(A?.users ?? chTotal)}</b></div>
              <ul className="grid gap-1.5">{ch.map(([name, v]) => <li key={name} className="grid grid-cols-[130px_1fr_60px_36px] items-center gap-2 text-sm"><span className="truncate">{name}</span><i className="block h-2 rounded-full bg-orange" style={{ width: `${(v / (ch[0][1] || 1)) * 100}%` }} /><b className="text-right">{num(v)}</b><small className="text-right text-muted">{chTotal ? Math.round((v / chTotal) * 100) : 0}%</small></li>)}</ul></div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {tile('Sessions', num(A?.sessions), 'GA4')}{tile('Conversions', num(A?.conversions ?? kev.reduce((a, p) => a + p[1], 0)), 'GA4')}{tile('28-day active users', compact(Number(A?.active_28d ?? 0)), 'GA4')}{tile('New users', num(A?.new_users), 'GA4')}{tile('Active users', num(A?.active_users), 'GA4')}
          </div>
          <Table rows={(S.ga4?.campaigns ?? []) as Row[]} cols={[['Campaign', (c) => c.name], ['Total users', (c) => num(c.users), 1], ['Sessions', (c) => num(c.sessions), 1], ['Avg engagement per session', (c) => dur(c.engagement_s), 1], ['Key events', (c) => num(c.key_events, 2), 1]]} />
        </section>
      )}
      {!has.meta && !has.google && !has.ga4 && <div className="panel text-center"><p className="font-semibold">Nothing to report for {monthLabel(m)}.</p><p className="sm mt-1">{portal ? 'Your report fills in once the month’s numbers are in.' : `Link ${client.name}’s Meta, Google Ads and Google Analytics accounts in Settings. The report fills in after the next sync.`}</p></div>}
    </div>
  )
}

function Table({ rows, cols }: { rows: Row[]; cols: [string, (r: Row) => React.ReactNode, 1?][] }) {
  if (!rows.length) return <p className="sm">Nothing to show for this month.</p>
  return (
    <div className="overflow-x-auto"><table className="table">
      <thead><tr>{cols.map(([h, , n]) => <th key={h} className={n ? 'num' : ''}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(([h, f, n]) => <td key={h} className={n ? 'num' : ''}>{f(r)}</td>)}</tr>)}</tbody>
    </table></div>
  )
}
