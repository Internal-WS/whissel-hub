import { compact, money } from '@/lib/format'

const COLORS = ['var(--color-orange)', 'var(--color-blue)']
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })

// one or two series per day on one value axis; a legend names them; hover a day for its numbers
export function Lines({ series, days, isMoney, height = 200 }: { series: { name: string; values: number[] }[]; days: string[]; isMoney?: boolean; height?: number }) {
  const pts = days.length
  if (!pts) return <p className="sm">No daily numbers for this month.</p>
  const W = 600, H = height, L = 52, R = 10, T = 12, B = 24
  let max = Math.max(1, ...series.flatMap((s) => s.values))
  const step = Math.pow(10, Math.floor(Math.log10(max))), nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((v) => v >= max / 3) ?? step
  max = Math.ceil(max / nice) * nice
  const x = (i: number) => L + (pts === 1 ? 0 : (i / (pts - 1)) * (W - L - R)), y = (v: number) => T + (1 - v / max) * (H - T - B)
  const fmt = (v: number) => (isMoney ? money(v) : compact(v))
  const grid: number[] = []; for (let v = 0; v <= max + 1e-9; v += nice) grid.push(v)
  const ticks = [...new Set([0, Math.round((pts - 1) / 2), pts - 1])]
  return (
    <div>
      {series.length > 1 && <div className="mb-2 flex gap-4 text-xs text-muted">{series.map((s, k) => <span key={s.name} className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4" style={{ background: COLORS[k] }} />{s.name}</span>)}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={series.map((s) => `${s.name}: highest ${fmt(Math.max(...s.values))}`).join('; ')}>
        {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2e2e2e" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#9a9a9a">{fmt(v)}</text></g>)}
        {ticks.map((i, n) => <text key={i} x={x(i)} y={H - 6} textAnchor={n === 0 ? 'start' : n === ticks.length - 1 ? 'end' : 'middle'} fontSize={11} fill="#9a9a9a">{day(days[i])}</text>)}
        {series.map((s, k) => <path key={s.name} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')} fill="none" stroke={COLORS[k]} strokeWidth={2} strokeLinejoin="round" />)}
        {days.map((d, i) => <rect key={d} x={x(i) - (W - L - R) / pts / 2} y={T} width={(W - L - R) / pts} height={H - T - B} fill="transparent"><title>{`${day(d)}: ${series.map((s) => `${s.name} ${fmt(s.values[i] ?? 0)}`).join(', ')}`}</title></rect>)}
      </svg>
    </div>
  )
}

// small daily bars with a label
export function Bars({ values, days, name, color = 0 }: { values: number[]; days: string[]; name: string; color?: number }) {
  if (!values.length) return <p className="sm">No daily numbers for this month.</p>
  const W = 270, H = 110, max = Math.max(1, ...values), w = W / values.length
  return (
    <div>
      <span className="sm">{name}</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 block h-28 w-full" role="img" aria-label={`${name} per day, highest ${compact(max)}`}>
        {values.map((v, i) => { const h = Math.max(1.5, (v / max) * (H - 4)); return <rect key={i} x={i * w + 0.8} y={H - h} width={Math.max(1, w - 1.6)} height={h} rx={1.5} fill={COLORS[color]}><title>{`${day(days[i])}: ${compact(v)}`}</title></rect> })}
      </svg>
    </div>
  )
}

// ---- the monthly SEO report (src/components/ReportView.tsx) ----

// longest first, one colour; the number and its share at the end of each bar (hover for the same in words)
export function RankBars({ rows, label }: { rows: { label: string; value: number }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value)), total = rows.reduce((a, r) => a + r.value, 0)
  if (!rows.length) return <p className="sm m-0">Nothing this month.</p>
  return (
    <ul className="rank" aria-label={label}>
      {rows.map((r) => {
        const share = total ? Math.round((r.value / total) * 100) : 0
        return (
          <li key={r.label} title={`${r.label}: ${r.value.toLocaleString('en-CA')} (${share}%)`}>
            <span className="truncate">{r.label}</span>
            <span className="rank-bar"><i style={{ width: `${Math.max(0.5, (r.value / max) * 100)}%` }} /></span>
            <span className="rank-v">{r.value.toLocaleString('en-CA')}<small>{share}%</small></span>
          </li>
        )
      })}
    </ul>
  )
}

// the position history chart lives in BandHistory.tsx (it runs in the browser for its hover card)
export { BAND_COLORS, BAND_LABEL } from '@/lib/bands'
export { BandHistory } from './BandHistory'
