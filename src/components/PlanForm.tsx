'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useFormStatus } from 'react-dom'
import { INTENTS, hasIntent, normKw, parsePlanLines } from '@/lib/seo'

type Box = { kind: string; label: string; target: number; have: { id: string; name: string; status: string }[] }
type Carry = { id: string; kind: string; name: string; note: string }

// keywords per type, one per line, with live counts and warnings for keywords already used
export function PlanForm({ action, hub, month, monthName, boxes, carry, used }: { action: (fd: FormData) => void; hub: 'seo' | 'marketing'; month: string; monthName: string; boxes: Box[]; carry: Carry[]; used: Record<string, string> }) {
  const [text, setText] = useState<Record<string, string>>({}), [moved, setMoved] = useState<Set<string>>(new Set())
  const [intents, setIntents] = useState<Record<string, string>>({}) // new blog keywords' search intent, by normalised keyword
  const parsed = Object.fromEntries(boxes.map((b) => { const lines = parsePlanLines(text[b.kind] ?? ''), dupes = b.kind === 'gbp' || hub === 'marketing' ? [] : lines.filter((l) => used[normKw(l.keyword)]); return [b.kind, { lines, dupes }] }))
  const fresh = boxes.reduce((a, b) => a + parsed[b.kind].lines.length - parsed[b.kind].dupes.length, 0), dupes = boxes.reduce((a, b) => a + parsed[b.kind].dupes.length, 0)
  const total = fresh + moved.size
  const toggle = (id: string, on: boolean) => setMoved((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="intents" value={JSON.stringify(intents)} />
      {carry.length > 0 && (
        <section className="panel">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="m-0">Not started yet ({carry.length})</h2>
            <label className="chk"><input type="checkbox" checked={moved.size === carry.length} onChange={(e) => setMoved(e.target.checked ? new Set(carry.map((c) => c.id)) : new Set())} />Select all</label></div>
          <p className="sm mt-1.5 mb-3">Tick anything you want to move into {monthName}.</p>
          <div className="grid gap-2 sm:grid-cols-2">{carry.map((c) => <label key={c.id} className="chk rounded-lg bg-[#1b1b1b] px-3 py-2"><input type="checkbox" name="carry" value={c.id} checked={moved.has(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} /><span className="grid"><b>{c.name}</b><span className="sm">{c.note}</span></span></label>)}</div>
        </section>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {boxes.map((b) => {
          const p = parsed[b.kind], movedHere = carry.filter((c) => c.kind === b.kind && moved.has(c.id)).length
          const left = Math.max(0, b.target - b.have.length - (p.lines.length - p.dupes.length) - movedHere), gbp = b.kind === 'gbp'
          return (
            <section key={b.kind} className="panel">
              <div className="mb-3 flex items-baseline justify-between gap-3"><h2 className="m-0">{b.label}</h2><span className="text-sm text-muted"><b className="text-ink">{b.have.length}</b> of {b.target} planned{b.target ? (left ? <> · <b className="text-orange-soft">{left}</b> to go</> : <> · <b className="text-green">target met</b></>) : ''}</span></div>
              {b.have.length > 0 && <ul className="mb-3 flex flex-wrap gap-1.5">{b.have.map((h) => <li key={h.id}><Link href={`/${hub}/items/${h.id}`} className="pill normal-case tracking-normal no-underline hover:text-ink">{h.name}</Link></li>)}</ul>}
              <label><span>{gbp ? 'Post topics' : hub === 'marketing' ? 'Names' : 'Keywords'}, one per line <span className="sm font-normal">· add a title after a | if you have one</span></span>
                <textarea name={`plan_${b.kind}`} rows={Math.min(12, Math.max(4, b.target - b.have.length + 1))} value={text[b.kind] ?? ''} onChange={(e) => setText({ ...text, [b.kind]: e.target.value })}
                  placeholder={gbp ? 'Holiday gift cards | Give the gift of speed this season\nNew Year’s Eve race night' : hub === 'marketing' ? 'Winter promo | Book before Jan 31 and save 15%\nSpring open house' : 'birthday party ideas Toronto | 12 Birthday Party Ideas Kids Actually Want\ncorporate team building Ontario'} />
              </label>
              {(p.lines.length > 0 || movedHere > 0) && <p className="sm mt-2">{p.lines.length - p.dupes.length} new{movedHere ? `, ${movedHere} moved in` : ''}</p>}
              {hub === 'seo' && hasIntent(b.kind) && p.lines.length > p.dupes.length && (
                <div className="mt-3 grid gap-1.5">
                  <span className="text-sm font-semibold">Search intent <span className="sm font-normal">· as agreed with the client</span></span>
                  {p.lines.filter((l) => !used[normKw(l.keyword)]).map((l) => (
                    <label key={normKw(l.keyword)} className="flex items-center justify-between gap-3 text-sm font-normal">
                      <span className="truncate">{l.keyword}</span>
                      <select value={intents[normKw(l.keyword)] ?? ''} onChange={(e) => setIntents({ ...intents, [normKw(l.keyword)]: e.target.value })} className="w-44 shrink-0">
                        <option value="">—</option>{INTENTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              {p.dupes.length > 0 && <p className="mt-1 text-[13px] text-amber">Already used, will be skipped: {p.dupes.map((d) => `${d.keyword} (${used[normKw(d.keyword)]})`).join(', ')}</p>}
            </section>
          )
        })}
      </div>
      <section className="panel sticky bottom-4 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
        <label className="chk"><input type="checkbox" name="spread" defaultChecked />Spread publish dates across {monthName} (weekdays)</label>
        <div className="flex items-center gap-3"><span className="sm">{total ? `${fresh} new${moved.size ? ` + ${moved.size} moved` : ''}${dupes ? ` · ${dupes} duplicate${dupes > 1 ? 's' : ''} skipped` : ''}` : 'Nothing to add yet'}</span><Go disabled={!total} label={`Add to ${monthName}`} /></div>
      </section>
    </form>
  )
}
function Go({ disabled, label }: { disabled: boolean; label: string }) {
  const { pending } = useFormStatus()
  return <button className="btn btn-primary" disabled={disabled || pending}>{pending ? 'Adding…' : label}</button>
}
