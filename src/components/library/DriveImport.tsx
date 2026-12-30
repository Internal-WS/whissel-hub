'use client'
// "Import from Google Drive" on a client's Images tab (super admins only): paste a folder link, the hub copies its photos
// into the library in the background (src/lib/driveImport.ts) and this box follows it until it's done.
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { driveImportStatus, importFromDrive } from '@/actions/library'
import type { DriveRun } from '@/lib/driveImport'

export function DriveImport({ clientId, initial }: { clientId: string; initial: DriveRun | null }) {
  const [run, setRun] = useState(initial), [link, setLink] = useState(''), [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition(), router = useRouter()
  const running = !!run && !run.finishedAt

  useEffect(() => {
    if (!running) return
    const t = setInterval(async () => {
      const next = await driveImportStatus(clientId).catch(() => null)
      if (!next) return
      setRun(next)
      if (next.finishedAt) router.refresh() // show the new photos
    }, 2500)
    return () => clearInterval(t)
  }, [running, clientId, router])

  const go = () => start(async () => {
    setErr(null)
    const r = await importFromDrive(clientId, link)
    if (!r.ok) { setErr(r.why); return }
    setLink('')
    setRun(await driveImportStatus(clientId))
  })

  return (
    <details className="panel mb-4" open={running || undefined}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <b>Import from Google Drive</b>
        <span className="sm">{running ? 'Importing…' : 'Super admins only'}</span>
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="sm m-0 max-w-[75ch]">Paste a Google Drive folder link. Its photos, and the ones in its subfolders, are added to this library like uploads, tagged with their subfolder names. Photos already imported are skipped, so it’s safe to run again. The folder must be shared with the hub’s Google account.</p>
        <div className="flex flex-wrap gap-2">
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" className="min-w-[260px] flex-1" disabled={running || pending} />
          <button type="button" className="btn btn-primary" onClick={go} disabled={!link.trim() || running || pending}>{pending ? 'Starting…' : 'Import'}</button>
        </div>
        {err && <p className="note-bad m-0">{err}</p>}
        {run && (
          <div className="grid gap-1 rounded-lg border border-line p-3 text-[13px]">
            <span>
              <b>{run.folder ? `“${run.folder}”` : 'The folder'}</b>{' · '}
              {run.error ? <span className="text-red">{run.error}</span>
                : running ? (run.found ? `${run.done} of ${run.found} photos` : 'Looking through the folder…')
                : `Done: ${run.added} added, ${run.skipped} already in the library${run.failed.length ? `, ${run.failed.length} couldn’t be added` : ''}.`}
            </span>
            {running && run.found > 0 && <span className="text-muted">{run.added} added, {run.skipped} already in the library{run.failed.length ? `, ${run.failed.length} couldn’t be added` : ''}</span>}
            {run.failed.length > 0 && (
              <details><summary className="cursor-pointer text-amber">The ones that couldn’t be added</summary>
                <ul className="m-0 mt-1 grid gap-0.5 pl-4">{run.failed.slice(0, 100).map((f, k) => <li key={k}>{f.name}: {f.why}</li>)}</ul>
              </details>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
