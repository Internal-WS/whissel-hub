'use client'
import { useState } from 'react'

// copies a block of text (e.g. the questionnaire as Markdown, to paste into Claude when writing the strategy)
export function CopyText({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" className="btn btn-sm" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000) }}>
      {done ? 'Copied' : label}
    </button>
  )
}
