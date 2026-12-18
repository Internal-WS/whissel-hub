'use client'
// A canvas that fills the rest of the window (the page itself doesn't scroll while it's open) and shows its content
// zoomed to fit. Wheel or pinch zooms around the pointer, dragging moves it, and the buttons zoom or fit it again.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

type View = { x: number; y: number; s: number }
const MIN = 0.2, MAX = 2.5
const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s))

export function ZoomPan({ children, label }: { children: ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null)
  const [v, setV] = useState<View>({ x: 0, y: 0, s: 1 })
  const [height, setHeight] = useState<number | null>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)

  const fit = useCallback(() => {
    const b = box.current, c = inner.current
    if (!b || !c) return
    const w = b.clientWidth, h = b.clientHeight, cw = c.scrollWidth, ch = c.scrollHeight
    const s = clamp(Math.min(w / cw, h / ch, 1))
    setV({ s, x: (w - cw * s) / 2, y: Math.max(0, (h - ch * s) / 2) })
  }, [])

  // zoom by a factor around a point of the canvas (the pointer, or the middle for the buttons)
  const zoom = useCallback((f: number, px?: number, py?: number) => {
    const b = box.current
    if (!b) return
    const x0 = px ?? b.clientWidth / 2, y0 = py ?? b.clientHeight / 2
    setV((o) => { const s = clamp(o.s * f), k = s / o.s; return { s, x: x0 - (x0 - o.x) * k, y: y0 - (y0 - o.y) * k } })
  }, [])

  useEffect(() => {
    const b = box.current
    if (!b) return
    // fill the window below the canvas's top; no page scrolling while the map is open
    const size = () => { setHeight(Math.max(320, window.innerHeight - b.getBoundingClientRect().top - 16)); requestAnimationFrame(fit) }
    size()
    window.addEventListener('resize', size)
    const html = document.documentElement, before = html.style.overflow
    html.style.overflow = 'hidden'
    window.scrollTo(0, 0)
    // the wheel listener can't be passive: it stops the page (and the browser's own zoom on pinch)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = b.getBoundingClientRect(), d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoom(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top)
    }
    b.addEventListener('wheel', wheel, { passive: false })
    return () => { window.removeEventListener('resize', size); b.removeEventListener('wheel', wheel); html.style.overflow = before }
  }, [fit, zoom])

  return (
    <div ref={box} role="region" aria-label={label} className="relative touch-none overflow-hidden rounded-xl border border-line bg-[#161616] select-none"
      style={{ height: height ?? '70vh', cursor: drag.current ? 'grabbing' : 'grab' }}
      onPointerDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('a,button')) return; drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={(e) => { const d = drag.current; if (!d || d.id !== e.pointerId) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; setV((o) => ({ ...o, x: o.x + dx, y: o.y + dy })) }}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
      onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) { const r = e.currentTarget.getBoundingClientRect(); zoom(1.6, e.clientX - r.left, e.clientY - r.top) } }}>
      <div ref={inner} className="absolute top-0 left-0 w-max p-4" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transformOrigin: '0 0' }}>
        {children}
      </div>
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-lg border border-line bg-panel/95 p-1 text-sm">
        <button type="button" className="btn btn-ghost btn-sm min-h-8 px-2.5" onClick={() => zoom(1 / 1.25)} aria-label="Zoom out">−</button>
        <span className="w-12 text-center tabular-nums text-muted">{Math.round(v.s * 100)}%</span>
        <button type="button" className="btn btn-ghost btn-sm min-h-8 px-2.5" onClick={() => zoom(1.25)} aria-label="Zoom in">+</button>
        <button type="button" className="btn btn-ghost btn-sm min-h-8 px-2.5" onClick={fit}>Fit</button>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 text-[11px] text-muted">Scroll or pinch to zoom · drag to move · double-click to zoom in</div>
    </div>
  )
}
