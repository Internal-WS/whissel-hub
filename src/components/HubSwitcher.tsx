'use client'
import { useState, useRef, useEffect } from 'react'
import Link from 'next/link'

type HubKey = 'seo' | 'marketing' | 'agency'
const HUBS: [HubKey, string][] = [['seo', 'SEO Hub'], ['marketing', 'Marketing Hub'], ['agency', 'Agency Hub']]

// links: each hub's first page this person can open, or null when they can't open any (src/lib/access.ts hubLinks)
export function HubSwitcher({ current, links }: { current: HubKey; links: Record<HubKey, string | null> }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }; document.addEventListener('click', close); return () => document.removeEventListener('click', close) }, [])
  const label = HUBS.find((h) => h[0] === current)![1]
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-md bg-[#1a1a1a] px-2.5 py-1 font-display text-[26px] leading-none tracking-wide text-white">
        {label}<span className="text-xs text-muted">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute top-full left-0 z-40 mt-2 grid min-w-48 rounded-lg border border-line bg-[#1a1a1a] p-1.5 shadow-2xl">
          {HUBS.filter(([k]) => links[k]).map(([k, l]) => (
            <Link key={k} role="menuitem" href={links[k]!} onClick={() => setOpen(false)}
              className={`rounded-md px-3 py-2 text-[15px] font-semibold no-underline hover:bg-panel-2 ${k === current ? 'text-orange-soft' : 'text-ink'}`}>{l}</Link>
          ))}
        </div>
      )}
    </div>
  )
}
