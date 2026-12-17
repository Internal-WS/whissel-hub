'use client'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setTag } from '@/actions/library'
import type { LibPhoto, LibraryData } from '@/lib/libraryData'
import { ACCEPT, filterPhotos, isNew, plural, useUploader, useUrlState } from './shared'
import { PhotoDetail } from './PhotoDetail'
import { ManageTags } from './ManageTags'

// The Images tab (team) and the portal's Images page (client): photo cards, filters, search, uploads,
// bulk tagging, managing tags, and the photo detail at ?photo=<id>. readOnly (Image library: View) shows it all without
// anything to add or change.
export function ImageLibrary({ data, team, readOnly = false }: { data: LibraryData; team: boolean; readOnly?: boolean }) {
  const { params, set } = useUrlState(), router = useRouter()
  const f = params.get('f') ?? 'all', q = params.get('q') ?? '', open = params.get('photo')
  const [search, setSearch] = useState(q)
  const [bulk, setBulk] = useState(false), [picked, setPicked] = useState<Set<string>>(new Set())
  const [tagsOpen, setTagsOpen] = useState(false), [note, setNote] = useState('')
  const [drag, setDrag] = useState(false), [busy, start] = useTransition()
  const fileRef = useRef<HTMLInputElement>(null)
  const { upload, progress } = useUploader(data.clientId)
  const { photos, tags } = data

  // a client filter only makes sense for the team
  const filter = team || f === 'all' ? f : 'all'
  const shown = useMemo(() => filterPhotos(photos, tags, filter, q), [photos, tags, filter, q])
  const tagName = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags])
  const current = open ? photos.find((p) => p.id === open) ?? null : null

  // the search box writes to the address bar a moment after typing stops
  useEffect(() => { if (search === q) return; const t = setTimeout(() => set({ q: search.trim() || null }), 300); return () => clearTimeout(t) }, [search, q, set])
  // drop photos anywhere on the page
  useEffect(() => {
    let depth = 0
    const has = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files')
    const enter = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); depth++; setDrag(true) }
    const leave = (e: DragEvent) => { if (!has(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDrag(false) }
    const over = (e: DragEvent) => { if (has(e)) e.preventDefault() }
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); depth = 0; setDrag(false); if (e.dataTransfer?.files.length) upload(e.dataTransfer.files, note) }
    if (readOnly) return
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave); window.addEventListener('dragover', over); window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop) }
  }, [upload, note, readOnly])

  const counts = { all: photos.length, new: photos.filter(isNew).length, untagged: photos.filter((p) => !p.tagIds.length).length }
  const chips: [string, string, number][] = team ? [['all', 'All', counts.all], ['new', 'New from client', counts.new], ['untagged', 'Untagged', counts.untagged], ...tags.map((t) => [t.id, t.name, t.count] as [string, string, number])] : []
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const sel = photos.filter((p) => picked.has(p.id))
  const bulkTag = (tagId: string) => {
    const all = sel.every((p) => p.tagIds.includes(tagId))
    start(async () => { await setTag([...picked], tagId, !all); router.refresh() })
  }

  return (
    <>
      {drag && <div className="drop-veil"><div>Drop photos to add them</div></div>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={team ? 'Search tags, descriptions, alt text' : 'Search descriptions'} aria-label="Search photos" className="w-72" />
          {team && !readOnly && <button type="button" className={`btn btn-sm ${bulk ? 'btn-primary' : ''}`} onClick={() => { setBulk(!bulk); if (bulk) setPicked(new Set()) }}>{bulk ? 'Done' : 'Bulk tag'}</button>}
          {team && !readOnly && <button type="button" className="btn btn-sm" onClick={() => setTagsOpen(!tagsOpen)} aria-expanded={tagsOpen}>Manage tags</button>}
        </div>
        {!readOnly && <div className="flex flex-wrap items-center gap-2">
          {!team && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What’s in these photos? (optional)" aria-label="What’s in these photos?" className="w-72" maxLength={500} />}
          <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files, note); e.target.value = '' }} />
          <button type="button" className="btn btn-sm btn-primary" disabled={!!progress} onClick={() => fileRef.current?.click()}>{progress ? `Uploading ${progress.done} of ${progress.total}…` : '+ Add photos'}</button>
        </div>}
      </div>
      {progress && <div className="upload-bar mb-4" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}><span style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>}
      {tagsOpen && team && !readOnly && <ManageTags clientId={data.clientId} tags={tags} />}
      {team && (
        <nav className="chips mb-4" aria-label="Filter photos">
          {chips.map(([key, label, n]) => <a key={key} href={`?f=${key}`} aria-current={filter === key ? 'page' : undefined} onClick={(e) => { e.preventDefault(); set({ f: key === 'all' ? null : key }) }}>{label}<b>{n}</b></a>)}
        </nav>
      )}
      {bulk && (
        <div className="bulk-bar mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-sm">{plural(picked.size, 'photo')} selected</b>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set(shown.map((p) => p.id)))}>Select all</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set())}>Select none</button>
            <button type="button" className="btn btn-sm" onClick={() => { setBulk(false); setPicked(new Set()) }}>Done</button>
            {busy && <span className="sm">Saving…</span>}
          </div>
          {tags.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {tags.map((t) => {
                const n = sel.filter((p) => p.tagIds.includes(t.id)).length, state = !sel.length || !n ? 'off' : n === sel.length ? 'on' : 'some'
                return <button key={t.id} type="button" className={`tag-toggle tag-${state}`} disabled={!sel.length || busy} aria-pressed={state === 'on'} onClick={() => bulkTag(t.id)}>{t.name}</button>
              })}
            </div>
          ) : <p className="sm mt-2">No tags yet. Add some under Manage tags.</p>}
        </div>
      )}
      {!photos.length ? <p className="panel text-center text-muted">{readOnly ? 'No photos yet.' : 'No photos yet. Add some, or drag them onto this page.'}</p>
        : !shown.length ? <p className="panel text-center text-muted">No photos match.</p> : (
          <div className="lib-grid">
            {shown.map((p) => <Card key={p.id} p={p} team={team} tagName={tagName} bulk={bulk} picked={picked.has(p.id)} onClick={() => (bulk ? toggle(p.id) : set({ photo: p.id }, true))} />)}
          </div>
        )}
      {current && <PhotoDetail p={current} tags={tags} team={team} readOnly={readOnly} onClose={() => set({ photo: null })} />}
    </>
  )
}

function Card({ p, team, tagName, bulk, picked, onClick }: { p: LibPhoto; team: boolean; tagName: Map<string, string>; bulk: boolean; picked: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`lib-card ${picked ? 'is-picked' : ''}`} onClick={onClick} aria-pressed={bulk ? picked : undefined} aria-label={p.description || p.alt || p.originalName || 'Photo'}>
      <span className="lib-thumb">
        <img src={p.preview} alt="" loading="lazy" />
        <span className="lib-badges">{team && isNew(p) && <span className="pill pill-orange">New from client</span>}</span>
        {bulk && <span className="lib-check" aria-hidden>{picked ? '✓' : ''}</span>}
      </span>
      {team && <span className="lib-tags">{p.tagIds.length ? p.tagIds.map((t) => <span key={t} className="pill">{tagName.get(t)}</span>) : <span className="sm">No tags</span>}</span>}
      {p.description && <span className="lib-desc">{p.description}</span>}
    </button>
  )
}
