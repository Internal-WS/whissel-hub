'use client'
// a keyword typed straight into its row on the Plan page: saves when you leave the box or press Enter, without reloading
import { useState, useTransition } from 'react'
import { saveKeyword } from '@/actions/aiWriter'

export function KeywordInput({ id, value }: { id: string; value: string }) {
  const [saved, setSaved] = useState(value)
  const [v, setV] = useState(value)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const save = () => {
    const next = v.replace(/\s+/g, ' ').trim()
    if (next === saved) { setV(saved); return }
    setMsg(null)
    start(async () => {
      const r = await saveKeyword(id, next)
      if (r.ok) { setSaved(next); setV(next); setMsg({ ok: true, text: 'Saved' }) }
      else { setV(saved); setMsg({ ok: false, text: r.error }) }
    })
  }
  return (
    <span className="grid gap-0.5">
      <input value={v} disabled={pending} aria-label="Keyword" maxLength={200}
        className="-mx-2 min-h-0 w-[calc(100%+1rem)] border-transparent bg-transparent px-2 py-1 font-semibold hover:border-line focus:border-line"
        onChange={(e) => setV(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } if (e.key === 'Escape') { setV(saved); e.currentTarget.blur() } }} />
      {pending ? <span className="sm">Saving…</span> : msg && <span className={`text-xs ${msg.ok ? 'text-green' : 'text-red'}`}>{msg.text}</span>}
    </span>
  )
}
