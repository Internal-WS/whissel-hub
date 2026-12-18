'use client'
// Keywords by position band, one column a month, best positions on top and brightest (an ordinal ramp of the
// hub's orange, checked for colour-blind readers and contrast on the panel). Pointing at a month (or tabbing to it)
// highlights its column and shows how many keywords sit in each band; the table below holds every number.
import { useState } from 'react'
import { compact } from '@/lib/format'
import { BAND_COLORS, BAND_LABEL } from '@/lib/bands'

const monthShort = (m: string, year: boolean) => new Date(`${m}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', ...(year ? { year: '2-digit' } : {}) }).replace(/\.$/, '')
const monthLong = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })
const fmt = (v: number) => v.toLocaleString('en-CA')

export function BandHistory({ months, bands }: { months: { month: string; counts: number[] }[]; bands: readonly string[] }) {
  const [on, setOn] = useState<number | null>(null)
  if (!months.length) return null
  const W = 640, H = 230, L = 46, R = 6, T = 10, B = 26, GAP = 2
  const totals = months.map((m) => m.counts.reduce((a, v) => a + v, 0))
  let max = Math.max(1, ...totals)
  const step = Math.pow(10, Math.floor(Math.log10(max))), nice = [1, 2, 2.5, 5, 10].map((k) => k * step).find((v) => v >= max / 4) ?? step
  max = Math.ceil(max / nice) * nice
  const grid: number[] = []; for (let v = 0; v <= max + 1e-9; v += nice) grid.push(v)
  const slot = (W - L - R) / months.length, bw = Math.min(24, slot * 0.62), y = (v: number) => T + (1 - v / max) * (H - T - B)
  const prevOf = (i: number) => (i > 0 ? months[i - 1] : null)
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">{bands.map((b, k) => <span key={b} className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm" style={{ background: BAND_COLORS[k] }} />{BAND_LABEL[k]}</span>)}</div>
      <div className="relative" onMouseLeave={() => setOn(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`Organic keywords by position, ${monthShort(months[0].month, true)} to ${monthShort(months.at(-1)!.month, true)}: ${totals.map((t, i) => `${monthShort(months[i].month, true)} ${fmt(t)}`).join(', ')}`}>
          {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2e2e2e" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#9a9a9a">{compact(v)}</text></g>)}
          {months.map((m, i) => {
            const x = L + slot * i + (slot - bw) / 2, last = i === months.length - 1, dim = on != null && on !== i
            let acc = 0
            const segs = m.counts.map((v, k) => ({ k, v })).reverse().map(({ k, v }) => { const bottom = y(acc); acc += v; return { k, v, top: y(acc), bottom } }).filter((s) => s.v > 0) // 51–100 at the bottom, 1–3 on top
            return (
              <g key={m.month} opacity={dim ? 0.35 : 1} style={{ transition: 'opacity .12s' }}>
                {on === i && <rect x={L + slot * i + 2} y={T} width={slot - 4} height={H - T - B} rx={4} fill="#ffffff0d" />}
                {segs.map((s, n) => {
                  const bottom = n ? s.bottom - GAP : s.bottom, h = bottom - s.top
                  if (h <= 0) return null
                  if (n < segs.length - 1) return <rect key={s.k} x={x} y={s.top} width={bw} height={h} fill={BAND_COLORS[s.k]} />
                  const r = Math.min(4, h, bw / 2) // the top of the column: rounded data end, square at the baseline
                  return <path key={s.k} d={`M${x},${bottom}V${s.top + r}Q${x},${s.top} ${x + r},${s.top}H${x + bw - r}Q${x + bw},${s.top} ${x + bw},${s.top + r}V${bottom}Z`} fill={BAND_COLORS[s.k]} />
                })}
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize={11} fill={last || on === i ? '#ffffff' : '#9a9a9a'} fontWeight={last || on === i ? 700 : 400}>{monthShort(m.month, i === 0 || m.month.slice(5, 7) === '01')}</text>
                {/* the hover and focus target: the whole slot, bigger than the column */}
                <rect x={L + slot * i} y={T} width={slot} height={H - T} fill="transparent" tabIndex={0} aria-label={`${monthLong(m.month)}: ${fmt(totals[i])} organic keywords`}
                  onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)} style={{ outline: 'none', cursor: 'default' }} />
              </g>
            )
          })}
        </svg>
        {on != null && <Tip month={months[on]} prev={prevOf(on)} total={totals[on]} left={((L + slot * on + slot / 2) / W) * 100} />}
      </div>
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

// the card beside the month: its total, then each band, best first, with its share and the change from the month before
function Tip({ month, prev, total, left }: { month: { month: string; counts: number[] }; prev: { counts: number[] } | null; total: number; left: number }) {
  const side = left > 60 ? 'right' : 'left' // keep the card inside the chart
  // a change only means something when the month before had numbers
  const before = prev && prev.counts.some((v) => v > 0) ? prev : null
  return (
    <div role="status" className="pointer-events-none absolute top-0 z-10 w-[290px] rounded-lg border border-line bg-[#1b1b1b] p-3 text-xs shadow-lg"
      style={side === 'left' ? { left: `calc(${left}% + 18px)` } : { right: `calc(${100 - left}% + 18px)` }}>
      <div className="mb-2 flex items-baseline justify-between gap-2"><b className="text-sm">{monthLong(month.month)}</b><span className="text-muted">{fmt(total)} organic keywords</span></div>
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {month.counts.map((v, k) => {
          const d = before ? v - before.counts[k] : null
          return (
            <li key={k} className="grid grid-cols-[10px_1fr_auto_34px_58px] items-center gap-2 whitespace-nowrap">
              <i className="inline-block size-2.5 rounded-sm" style={{ background: BAND_COLORS[k] }} />
              <span className="text-muted">{BAND_LABEL[k]}</span>
              <b className="text-right tabular-nums">{fmt(v)}</b>
              <span className="text-right tabular-nums text-muted">{total ? `${Math.round((v / total) * 100)}%` : '–'}</span>
              <span className="text-right text-[10.5px] tabular-nums text-muted">{d ? `${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}` : ''}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
