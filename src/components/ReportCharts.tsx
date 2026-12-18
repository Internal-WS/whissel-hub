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

// search terms by position band, one column a month, best positions at the bottom and brightest. An ordinal ramp of the
// hub's orange, checked for colour-blind readers and contrast on the panel (#232323); the table below holds the numbers.
export const BAND_COLORS = ['#fbc4a0', '#f59a62', '#f26b21', '#cf581b', '#a84716']
export const BAND_LABEL = ['Positions 1–3', '4–10', '11–20', '21–50', '51–100']
const monthShort = (m: string, year: boolean) => new Date(`${m}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', ...(year ? { year: '2-digit' } : {}) }).replace(/\.$/, '')
export function BandHistory({ months, bands }: { months: { month: string; counts: number[] }[]; bands: readonly string[] }) {
  if (!months.length) return null
  const W = 640, H = 230, L = 46, R = 6, T = 10, B = 26, GAP = 2
  const totals = months.map((m) => m.counts.reduce((a, v) => a + v, 0))
  let max = Math.max(1, ...totals)
  const step = Math.pow(10, Math.floor(Math.log10(max))), nice = [1, 2, 2.5, 5, 10].map((k) => k * step).find((v) => v >= max / 4) ?? step
  max = Math.ceil(max / nice) * nice
  const grid: number[] = []; for (let v = 0; v <= max + 1e-9; v += nice) grid.push(v)
  const slot = (W - L - R) / months.length, bw = Math.min(24, slot * 0.62), y = (v: number) => T + (1 - v / max) * (H - T - B)
  const fmt = (v: number) => v.toLocaleString('en-CA')
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">{bands.map((b, k) => <span key={b} className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm" style={{ background: BAND_COLORS[k] }} />{BAND_LABEL[k]}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`Search terms by position, ${monthShort(months[0].month, true)} to ${monthShort(months.at(-1)!.month, true)}: ${totals.map((t, i) => `${monthShort(months[i].month, true)} ${fmt(t)}`).join(', ')}`}>
        {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2e2e2e" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#9a9a9a">{compact(v)}</text></g>)}
        {months.map((m, i) => {
          const x = L + slot * i + (slot - bw) / 2, last = i === months.length - 1
          let acc = 0
          const segs = m.counts.map((v, k) => { const bottom = y(acc); acc += v; return { k, v, top: y(acc), bottom } }).filter((s) => s.v > 0)
          return (
            <g key={m.month}>
              {segs.map((s, n) => {
                const bottom = n ? s.bottom - GAP : s.bottom, h = bottom - s.top
                if (h <= 0) return null
                if (n < segs.length - 1) return <rect key={s.k} x={x} y={s.top} width={bw} height={h} fill={BAND_COLORS[s.k]} />
                const r = Math.min(4, h, bw / 2) // the top of the column: rounded data end, square at the baseline
                return <path key={s.k} d={`M${x},${bottom}V${s.top + r}Q${x},${s.top} ${x + r},${s.top}H${x + bw - r}Q${x + bw},${s.top} ${x + bw},${s.top + r}V${bottom}Z`} fill={BAND_COLORS[s.k]} />
              })}
              <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize={11} fill={last ? '#ffffff' : '#9a9a9a'} fontWeight={last ? 700 : 400}>{monthShort(m.month, i === 0 || m.month.slice(5, 7) === '01')}</text>
              <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent"><title>{`${monthShort(m.month, true)}: ${fmt(totals[i])} search terms\n${m.counts.map((v, k) => `${BAND_LABEL[k]}: ${fmt(v)}`).join('\n')}`}</title></rect>
            </g>
          )
        })}
      </svg>
      <details className="mt-2">
        <summary className="sm cursor-pointer">Show as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="table">
            <thead><tr><th>Month</th>{BAND_LABEL.map((b) => <th key={b} className="num">{b}</th>)}<th className="num">All</th></tr></thead>
            <tbody>{months.map((m, i) => <tr key={m.month}><td>{monthShort(m.month, true)}</td>{m.counts.map((v, k) => <td key={k} className="num">{fmt(v)}</td>)}<td className="num">{fmt(totals[i])}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
