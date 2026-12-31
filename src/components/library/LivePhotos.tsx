'use client'
// Agency Hub → "Photos from live pages" (super admins): live deliverables with no photo in the hub get the photos from
// their own live page (src/lib/liveImages.ts). Preview reads the pages and says what it would add; Start saves them.
// It runs in the hub's background (src/lib/liveImagesRun.ts) and this box follows it.
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { livePhotosStatus, startLivePhotos } from '@/actions/library'
import type { LiveRun } from '@/lib/liveImagesRun'

type Option = { id: string; name: string; blogs: number; all: number }
const mins = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`)

// `fixed`: on one client's Images tab, only that client (no client picker)
export function LivePhotos({ options, initial, fixed = false }: { options: Option[]; initial: LiveRun | null; fixed?: boolean }) {
  const [run, setRun] = useState(initial), [client, setClient] = useState(fixed ? (options[0]?.id ?? '') : ''), [kinds, setKinds] = useState<'blog' | 'all'>('blog')
  const [err, setErr] = useState<string | null>(null), [pending, start] = useTransition(), router = useRouter()
  const running = !!run && !run.finishedAt
  const pick = options.find((o) => o.id === client)
  const count = pick ? pick[kinds === 'all' ? 'all' : 'blogs'] : options.reduce((n, o) => n + o[kinds === 'all' ? 'all' : 'blogs'], 0)

  useEffect(() => {
    if (!running) return
    const t = setInterval(async () => {
      const next = await livePhotosStatus().catch(() => null)
      if (!next) return
      setRun(next)
      if (next.finishedAt) router.refresh()
    }, 3000)
    return () => clearInterval(t)
  }, [running, router])

  const go = (write: boolean) => start(async () => {
    setErr(null)
    const r = await startLivePhotos(client, kinds, write)
    if (!r.ok) { setErr(r.why); return }
    setRun(await livePhotosStatus())
  })
  const would = run ? run.clients.reduce((n, c) => n + c.withPhotos, 0) : 0

  return (
    <details className={`panel ${fixed ? 'mb-4' : 'mb-6'}`} open={running || undefined}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <b>Photos from live pages</b>
        <span className="sm">{running ? (run.phase === 'saving' ? 'Saving photos…' : 'Reading pages…') : `${count} live ${kinds === 'all' ? 'pages' : 'blogs'} with no photo`}</span>
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="sm m-0 max-w-[80ch]">Live deliverables with no photo in the hub (most came from the Sheets without their images) get the photos from their own live page: the featured image and the post’s own pictures, not the site’s header, footer or related posts. They’re saved in the client’s library, tagged Website, and the first is featured. Preview first: it reads the pages and saves nothing. Safe to run again.</p>
        <div className="flex flex-wrap items-center gap-2">
          {!fixed && <select value={client} onChange={(e) => setClient(e.target.value)} disabled={running || pending} aria-label="Client" className="w-auto">
            <option value="">Every client</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name} ({kinds === 'all' ? o.all : o.blogs})</option>)}
          </select>}
          <div className="seg">
            <button type="button" aria-pressed={kinds === 'blog'} onClick={() => setKinds('blog')} disabled={running || pending}>Blogs</button>
            <button type="button" aria-pressed={kinds === 'all'} onClick={() => setKinds('all')} disabled={running || pending}>All live pages</button>
          </div>
          <span className="ml-auto flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(false)} disabled={!count || running || pending}>Preview</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => go(true)} disabled={!count || running || pending}>{pending ? 'Starting…' : `Add photos to ${count}`}</button>
          </span>
        </div>
        {err && <p className="note-bad m-0">{err}</p>}
        {run && (
          <div className="grid gap-1.5 rounded-lg border border-line p-3 text-[13px]">
            <span><b>{run.write ? 'Adding photos' : 'Preview'}</b> · {run.scope} · started by {run.by}</span>
            {run.error ? <span className="text-red">{run.error}</span>
              : run.phase === 'reading' ? <span>Reading pages: {run.read} of {run.total}{run.unread ? ` (${run.unread} couldn’t be read)` : ''}</span>
              : run.phase === 'saving' ? <span>Saving: {run.saved} of {would} deliverables done, {run.attached} photos added</span>
              : run.write ? <span>Done in {mins((run.finishedAt ?? Date.now()) - run.startedAt)}: {run.saved} of {run.total} got photos ({run.attached} added{run.photoErrors ? `, ${run.photoErrors} couldn’t be saved` : ''}); {run.unread} pages couldn’t be read.</span>
              : <span>Done in {mins((run.finishedAt ?? Date.now()) - run.startedAt)}: {would} of {run.total} would get photos; {run.unread} pages couldn’t be read. Nothing was saved.</span>}
            {run.total > 0 && running && <div className="h-1.5 overflow-hidden rounded bg-[#1a1a1a]"><div className="h-full bg-grad" style={{ width: `${Math.round(100 * (run.phase === 'saving' ? run.saved / Math.max(1, would) : run.read / run.total))}%` }} /></div>}
            {run.clients.length > 0 && (
              <details open={!running && run.clients.length <= 3}><summary className="cursor-pointer text-muted">By client</summary>
                <ul className="m-0 mt-1 grid gap-1 pl-4">{run.clients.map((c) => (
                  <li key={c.clientId}><b>{c.name}</b>: {c.pages} pages, {c.withPhotos} with photos{run.write ? ` (${c.attached} added)` : ` (${c.photos} photos)`}, {c.pages - c.withPhotos - c.unread} with none found, {c.unread} couldn’t be read{c.siteWide ? `; ${c.siteWide} left out as site-wide` : ''}
                    {c.examples[0] && <div className="truncate text-muted">e.g. {c.examples[0]}</div>}
                    {c.why[0] && <div className="text-amber">couldn’t read: {c.why[0]}</div>}
                  </li>
                ))}</ul>
              </details>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
