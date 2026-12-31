// The SEO SOP as one map: a row per area of work, the same columns for each (src/lib/workflowMap.ts). Drawn with one
// CSS grid: column bands behind, a line through each row's boxes, and the "Fail → fix" loops under it. Server-rendered.
import type { CSSProperties } from 'react'
import { ZoomPan } from './ZoomPan'
import { MAP_COLUMNS, MAP_GROUPS, MAP_LEGEND, WORKFLOW_MAP, type MapBox, type MapKind } from '@/lib/workflowMap'

const COLS = MAP_COLUMNS.length
// the grid: a label column, then one per stage
const grid: CSSProperties = { gridTemplateColumns: `140px repeat(${COLS}, minmax(136px, 1fr))` }
// a line or loop from the middle of one column to the middle of another: inset by half a column at each end
const between = (from: number, to: number): CSSProperties => {
  const a = Math.min(from, to), b = Math.max(from, to), n = b - a + 1
  return { gridColumn: `${a + 1} / ${b + 2}`, marginLeft: `${50 / n}%`, marginRight: `${50 / n}%` }
}

function Chip({ kind, planned, label }: { kind: MapKind; planned?: boolean; label: string }) {
  return <span className={`wm-box wm-${kind} ${planned ? 'wm-planned' : ''} px-3 py-1 text-[11px] font-semibold`}>{label}</span>
}

// a stored workflow's step as the Workflows page reads it: its people, its checklist, and whether it's still in the live version
export type MapStep = { who: string | null; checks: string | null; gone: boolean }

export function WorkflowMap({ step }: { step: (flow: string, step: string) => MapStep }) {
  // rows: 1 group headings, 2 column titles, then two per area (its boxes, then its loops)
  const rowOf = (n: number) => 3 + n * 2
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">{MAP_LEGEND.map((l) => <Chip key={l.label} {...l} />)}</div>
      <div className="ml-[calc(50%-50vw+24px)] w-[calc(100vw-48px)]">
      <ZoomPan label="Workflow map">
        <div className="relative grid w-[1900px] gap-x-3" style={grid}>
          {MAP_GROUPS.map((g) => (
            <div key={g.label} aria-hidden className={`wm-band wm-band-${g.kind}`} style={{ gridColumn: `${g.from + 1} / ${g.to + 2}`, gridRow: '1 / -1' }} />
          ))}
          {MAP_GROUPS.map((g) => (
            <div key={g.label} className={`wm-group wm-group-${g.kind} relative z-[1] px-2 pt-2 text-[15px]`} style={{ gridColumn: `${g.from + 1} / ${g.to + 2}`, gridRow: 1 }}>{g.label}</div>
          ))}
          {MAP_COLUMNS.map((c, i) => (
            <div key={i} className="relative z-[1] px-2 pt-2 pb-4 text-center text-[12.5px] font-semibold text-muted" style={{ gridColumn: i + 2, gridRow: 2 }}>
              {c.title}{'sub' in c && <div className="font-normal normal-case tracking-normal">{c.sub}</div>}
            </div>
          ))}
          {WORKFLOW_MAP.map((r, n) => {
            const row = rowOf(n), cols = r.boxes.map((b) => b.col)
            return [
              <div key={`${r.key}-name`} className="relative z-[1] self-center pr-2" style={{ gridColumn: 1, gridRow: row }}>
                <b className="text-sm">{r.name}</b>
                <div className="text-xs text-muted">{r.note}</div>
                {r.flow && <a href={`/agency/workflows?view=settings#flow-${r.flow}`} className="text-[11px] text-orange-soft no-underline hover:underline">Workflow in the hub</a>}
              </div>,
              <div key={`${r.key}-line`} aria-hidden className="wm-line relative z-[1] self-center" style={{ ...between(Math.min(...cols), Math.max(...cols)), gridRow: row }} />,
              ...r.boxes.map((b) => <Box key={`${r.key}-${b.col}`} b={b} row={row} live={r.flow && b.step ? step(r.flow, b.step) : null} />),
              <div key={`${r.key}-under`} className="relative z-[1] grid content-start gap-1 pt-1 pb-7" style={{ gridColumn: `2 / ${COLS + 2}`, gridRow: row + 1 }}>
                <div className="relative grid gap-x-3 gap-y-4" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(136px, 1fr))` }}>
                  {(r.loops ?? []).map((l, i) => {
                    const s = between(l.from, l.to)
                    return (
                      <div key={i} className={`wm-loop wm-loop-${l.tone} relative`} style={{ gridColumn: `${Math.min(l.from, l.to)} / ${Math.max(l.from, l.to) + 1}`, gridRow: i + 1, marginLeft: s.marginLeft, marginRight: s.marginRight }}>
                        <span>{l.label}</span>
                      </div>
                    )
                  })}
                </div>
                {r.after && <div className="pl-1 text-[11px] text-muted">↳ {r.after}</div>}
              </div>,
            ]
          })}
        </div>
      </ZoomPan>
      </div>
    </div>
  )
}

function Box({ b, row, live }: { b: MapBox; row: number; live: MapStep | null }) {
  // a step taken out of the live workflow shows as planned, with a note, until the map's text is updated
  const off = b.planned || live?.gone
  return (
    <div className={`wm-box wm-${b.kind} ${off ? 'wm-planned' : ''} relative z-[2] grid min-h-[78px] content-center gap-0.5 px-2.5 py-2 text-center`} style={{ gridColumn: b.col + 1, gridRow: row }}>
      <b className="text-[11.5px] leading-tight">{live?.who ? `${b.title} · ${live.who}` : b.title}</b>
      <span className="text-[11px] leading-snug opacity-85">{b.text}</span>
      {live?.checks && <span className="text-[10.5px] opacity-70">{live.checks}</span>}
      {live?.gone && <span className="text-[10.5px] opacity-70">Not in the live workflow</span>}
    </div>
  )
}
