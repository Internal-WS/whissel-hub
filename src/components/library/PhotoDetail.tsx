'use client'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { addTagToPhoto, deletePhoto, setTag, updatePhoto } from '@/actions/library'
import type { LibPhoto, LibTag } from '@/lib/libraryData'

const when = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' })
const size = (n: number | null) => (n == null ? '' : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`)

// One photo, over the grid (its own address: ?photo=<id>). Esc or a click outside closes it.
export function PhotoDetail({ p, tags, team, readOnly = false, onClose }: { p: LibPhoto; tags: LibTag[]; team: boolean; readOnly?: boolean; onClose: () => void }) {
  const router = useRouter(), [busy, start] = useTransition()
  const [newTag, setNewTag] = useState(''), [copied, setCopied] = useState(false), [err, setErr] = useState('')
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was }
  }, [onClose])
  const run = (fn: () => Promise<unknown>) => start(async () => { setErr(''); try { await fn(); router.refresh() } catch (e) { setErr(e instanceof Error ? e.message : 'That didn’t save.') } })
  const save = (field: 'description' | 'altText', v: string) => { if (v.trim() !== (field === 'altText' ? p.alt : p.description)) run(() => updatePhoto(p.id, field, v)) }
  const remove = () => {
    if (!confirm('Delete this photo? It’s also taken off any deliverable using it.')) return
    run(async () => { await deletePhoto(p.id); onClose() })
  }
  const copy = async () => { await navigator.clipboard.writeText(new URL(p.full, location.origin).href); setCopied(true); setTimeout(() => setCopied(false), 1500) }

  return (
    <div className="modal-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal modal-photo" role="dialog" aria-modal="true" aria-label="Photo">
        <button type="button" className="modal-x" onClick={onClose} aria-label="Close">×</button>
        <div className="photo-big"><img src={p.full} alt={p.alt} /></div>
        <div className="grid content-start gap-4">
          <p className="sm m-0">{[p.addedBy, when(p.createdAt), p.width && p.height ? `${p.width}×${p.height}` : '', size(p.size)].filter(Boolean).join(' · ')}</p>
          {team && (
            <div>
              <div className="boxh">Tags</div>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => { const on = p.tagIds.includes(t.id); return <button key={t.id} type="button" className={`tag-toggle tag-${on ? 'on' : 'off'}`} aria-pressed={on} disabled={busy || readOnly} onClick={() => run(() => setTag([p.id], t.id, !on))}>{t.name}</button> })}
              </div>
              {!readOnly && <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = newTag.trim(); if (n) { setNewTag(''); run(() => addTagToPhoto(p.id, n)) } }}>
                <input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="New tag" aria-label="New tag" maxLength={60} />
                <button className="btn btn-sm" disabled={busy}>Add</button>
              </form>}
            </div>
          )}
          <label className="grid gap-1 text-sm font-semibold">Description
            <textarea key={`d${p.id}${p.description}`} defaultValue={p.description} rows={2} maxLength={1000} disabled={!p.mine} onBlur={(e) => save('description', e.target.value)} placeholder="What’s in the photo" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Alt text
            <input key={`a${p.id}${p.alt}`} defaultValue={p.alt} maxLength={250} disabled={!p.mine} onBlur={(e) => save('altText', e.target.value)} placeholder="Describe the photo for screen readers and Google" className={!p.alt ? 'field-empty' : ''} />
          </label>
          {team && (
            <div>
              <div className="boxh">Used in</div>
              {p.uses.length ? <ul className="m-0 grid list-none gap-1 p-0">{p.uses.map((u) => <li key={u.id}><a href={u.href} className="text-orange-soft">{u.name}</a></li>)}</ul> : <p className="sm m-0">Not used on any deliverable yet.</p>}
            </div>
          )}
          {err && <p className="note-bad m-0">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-sm" href={p.full} target="_blank" rel="noopener noreferrer">Open full size</a>
            {team && <button type="button" className="btn btn-sm" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>}
            {p.mine && <button type="button" className="btn btn-sm btn-danger" onClick={remove} disabled={busy}>Delete</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
