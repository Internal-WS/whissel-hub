'use client'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { attachImages, makeFeatured, pickerLibrary, removeUse, setUseAlt } from '@/actions/library'
import type { ItemImage, LibraryData } from '@/lib/libraryData'
import { ACCEPT, filterPhotos, isNew, plural, useUploader } from './shared'

// A deliverable's Images panel (team): choose from the library or upload, alt text per image, featured, remove.
// readOnly: can't change this deliverable; canUpload: may add photos to the client's library (Image library: Edit)
export function ItemImages({ itemId, clientId, images, inArticle = 0, readOnly = false, canUpload = true }: { itemId: string; clientId: string; images: ItemImage[]; inArticle?: number; readOnly?: boolean; canUpload?: boolean }) {
  const router = useRouter(), [busy, start] = useTransition(), [picking, setPicking] = useState(false), [err, setErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const { upload, progress } = useUploader(clientId, { itemId })
  const run = (fn: () => Promise<unknown>) => start(async () => { setErr(''); try { await fn(); router.refresh() } catch (e) { setErr(e instanceof Error ? e.message : 'That didn’t save.') } })
  const noAlt = images.filter((i) => !i.alt).length

  return (
    <section className="panel" id="images">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0">Images{images.length ? <span className="sm ml-2 font-normal">{images.length}</span> : null}</h2>
        {!readOnly && <div className="flex gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setPicking(true)}>Choose from library</button>
          <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = '' }} />
          {canUpload && <button type="button" className="btn btn-sm" disabled={!!progress} onClick={() => fileRef.current?.click()}>{progress ? `Uploading ${progress.done} of ${progress.total}…` : '+ Upload'}</button>}
        </div>}
      </div>
      {!images.length ? (inArticle ? <p className="sm mb-0">No featured image yet. The article has {plural(inArticle, 'image')} of its own.</p> : <p className="note-warn mb-0">No image yet.</p>) : noAlt > 0 && <p className="note-warn mb-3">{plural(noAlt, 'image')} missing alt text.</p>}
      {images.length > 0 && (
        <ul className="item-imgs">
          {images.map((im) => (
            <li key={im.useId}>
              <a href={im.full} target="_blank" rel="noopener noreferrer" className="lib-thumb"><img src={im.preview} alt="" loading="lazy" /></a>
              <div className="grid min-w-0 content-start gap-2">
                {readOnly ? <p className="m-0 text-sm">{im.alt || <span className="text-amber">No alt text</span>}{im.featured && <span className="pill pill-orange ml-2">Featured</span>}</p> : <>
                <input key={`${im.useId}${im.alt}`} defaultValue={im.alt} maxLength={250} placeholder="Alt text" aria-label="Alt text" className={!im.alt ? 'field-empty' : ''}
                  onBlur={(e) => { if (e.target.value.trim() !== im.alt) run(() => setUseAlt(im.useId, e.target.value)) }} />
                <div className="flex flex-wrap items-center gap-2">
                  {im.featured ? <span className="pill pill-orange">Featured</span> : <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => makeFeatured(im.useId))}>Make featured</button>}
                  <button type="button" className="btn btn-sm btn-ghost btn-danger" disabled={busy} onClick={() => run(() => removeUse(im.useId))}>Remove</button>
                </div></>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="note-bad mt-3 mb-0">{err}</p>}
      {picking && <Picker itemId={itemId} have={images.map((i) => i.imageId)} onClose={() => setPicking(false)} onPick={(ids) => run(async () => { await attachImages(itemId, ids); setPicking(false) })} busy={busy} />}
    </section>
  )
}

// the library in a modal, with the same filters and search; tick several photos
function Picker({ itemId, have, onClose, onPick, busy }: { itemId: string; have: string[]; onClose: () => void; onPick: (ids: string[]) => void; busy: boolean }) {
  const [data, setData] = useState<LibraryData | null>(null), [f, setF] = useState('all'), [q, setQ] = useState(''), [picked, setPicked] = useState<string[]>([])
  useEffect(() => { pickerLibrary(itemId).then(setData).catch(() => setData({ clientId: '', photos: [], tags: [], team: true })) }, [itemId])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const shown = useMemo(() => (data ? filterPhotos(data.photos, data.tags, f, q) : []), [data, f, q])
  const chips: [string, string, number][] = data ? [['all', 'All', data.photos.length], ['new', 'New from client', data.photos.filter(isNew).length], ['untagged', 'Untagged', data.photos.filter((p) => !p.tagIds.length).length], ...data.tags.map((t) => [t.id, t.name, t.count] as [string, string, number])] : []
  const toggle = (id: string) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  return (
    <div className="modal-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal modal-picker" role="dialog" aria-modal="true" aria-label="Choose from library">
        <button type="button" className="modal-x" onClick={onClose} aria-label="Close">×</button>
        <h2 className="mt-0 mb-3">Choose from library</h2>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tags, descriptions, alt text" aria-label="Search photos" className="mb-3" />
        <nav className="chips mb-3" aria-label="Filter photos">{chips.map(([k, label, n]) => <a key={k} href="#" aria-current={f === k ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setF(k) }}>{label}<b>{n}</b></a>)}</nav>
        <div className="picker-body">
          {!data ? <p className="sm">Loading…</p> : !shown.length ? <p className="sm">{data.photos.length ? 'No photos match.' : 'The library is empty. Use “+ Upload” instead.'}</p> : (
            <div className="lib-grid lib-grid-sm">
              {shown.map((p) => {
                const on = picked.includes(p.id), used = have.includes(p.id)
                return (
                  <button key={p.id} type="button" className={`lib-card ${on ? 'is-picked' : ''}`} disabled={used} onClick={() => toggle(p.id)} aria-pressed={on} title={used ? 'Already on this deliverable' : p.description || p.alt}>
                    <span className="lib-thumb"><img src={p.preview} alt="" loading="lazy" /><span className="lib-check" aria-hidden>{on ? '✓' : used ? '•' : ''}</span></span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <span className="sm mr-auto">{picked.length ? `${plural(picked.length, 'photo')} ticked` : 'Tick the photos to add'}</span>
          <button type="button" className="btn btn-sm" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-sm btn-primary" disabled={!picked.length || busy} onClick={() => onPick(picked)}>Add {picked.length || ''}</button>
        </div>
      </div>
    </div>
  )
}
