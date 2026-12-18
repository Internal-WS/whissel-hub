'use client'
// Tabs over panels that are already rendered (on the server): only the chosen one shows. Buttons are type="button",
// so tabs inside a form (the report while it's being written) never submit it. Arrow keys move between tabs.
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'

export function PanelTabs({ labels, label, children }: { labels: string[]; label: string; children: ReactNode[] }) {
  const [on, setOn] = useState(0), id = useId()
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = (on + d + labels.length) % labels.length
    setOn(next)
    document.getElementById(`${id}-tab-${next}`)?.focus()
  }
  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label={label} className="chips flex-wrap">
        {labels.map((l, i) => (
          <button key={l + i} id={`${id}-tab-${i}`} type="button" role="tab" aria-selected={on === i} aria-controls={`${id}-panel-${i}`} tabIndex={on === i ? 0 : -1}
            onClick={() => setOn(i)} onKeyDown={key}>{l}</button>
        ))}
      </div>
      {children.map((c, i) => (
        <div key={i} id={`${id}-panel-${i}`} role="tabpanel" aria-labelledby={`${id}-tab-${i}`} hidden={on !== i} className="grid gap-4">{c}</div>
      ))}
    </div>
  )
}
