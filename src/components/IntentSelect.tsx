'use client'
// a blog's search intent on the Plan page: saves as soon as it changes, without reloading the page
import { useState, useTransition } from 'react'
import { INTENTS } from '@/lib/seo'
import { saveIntent } from '@/actions/aiWriter'

export function IntentSelect({ id, value, label }: { id: string; value: string | null; label: string }) {
  const [v, setV] = useState(value ?? '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  return (
    <span className="grid justify-items-start gap-0.5">
      <select value={v} disabled={pending} aria-label={`Search intent for ${label}`}
        className={`w-full max-w-[170px] min-h-0 py-1 text-[13px] ${v ? '' : 'border-amber text-amber'}`}
        onChange={(e) => {
          const before = v, next = e.target.value
          setV(next); setMsg(null)
          start(async () => {
            const r = await saveIntent(id, next)
            if (r.ok) setMsg({ ok: true, text: 'Saved' })
            else { setV(before); setMsg({ ok: false, text: r.error }) }
          })
        }}>
        <option value="">Choose…</option>
        {INTENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {pending ? <span className="sm">Saving…</span> : msg && <span className={`text-xs ${msg.ok ? 'text-green' : 'text-red'}`}>{msg.text}</span>}
    </span>
  )
}
