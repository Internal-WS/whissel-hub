'use client'
// Attachments on a deliverable (team page): add files, choose which ones the client can see, remove them.
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { deleteAttachment, setAttachmentVisible, uploadAttachment } from '@/actions/files'
import type { Attachment } from '@/lib/fileData'
import { useUrlState } from '@/components/library/shared'
import { fmtBytes } from '@/lib/format'

const MAX = 25 * 1024 * 1024

// readOnly: may download, not add, show to the client or remove
export function ItemFiles({ itemId, files, accept, clientSees, readOnly = false }: { itemId: string; files: Attachment[]; accept: string; clientSees: boolean; readOnly?: boolean }) {
  const router = useRouter(), { set } = useUrlState(), input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [showClient, setShowClient] = useState(false)

  async function upload(list: FileList | null) {
    const picked = [...(list ?? [])].slice(0, 20)
    if (!picked.length) return
    const failed: string[] = []
    let added = 0
    for (const [n, file] of picked.entries()) {
      setBusy(`Uploading ${n + 1} of ${picked.length}…`)
      if (file.size > MAX) { failed.push(`${file.name}: over 25 MB`); continue }
      const fd = new FormData()
      fd.set('file', file)
      if (showClient) fd.set('clientVisible', 'on')
      try { const r = await uploadAttachment(itemId, fd); if (r.ok) added++; else failed.push(`${file.name}: ${r.why}`) } catch { failed.push(`${file.name}: the upload stopped`) }
    }
    setBusy(null)
    if (input.current) input.current.value = ''
    router.refresh()
    const ok = added ? `${added} file${added === 1 ? '' : 's'} attached` : ''
    set(failed.length ? { err: [ok, `couldn’t attach ${failed.slice(0, 2).join('; ')}${failed.length > 2 ? '…' : ''}`].filter(Boolean).join('. ') } : { ok })
  }
  async function run(label: string, fn: () => Promise<{ ok: boolean }>) {
    setBusy(label)
    try { await fn() } finally { setBusy(null); router.refresh() }
  }

  return (
    <section className="panel" id="files">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0">Files{files.length ? ` (${files.length})` : ''}</h2>
        {!readOnly && <div className="flex flex-wrap items-center gap-3">
          <label className="chk"><input type="checkbox" checked={showClient} onChange={(e) => setShowClient(e.target.checked)} />Client can see new files</label>
          <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={!!busy}>+ Attach files</button>
          <input ref={input} type="file" multiple accept={accept} hidden onChange={(e) => upload(e.target.files)} />
        </div>}
      </div>
      {busy && <p className="sm" role="status">{busy}</p>}
      {files.length ? (
        <ul className="m-0 list-none p-0">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2 last:border-b-0">
              <div className="grid min-w-0 flex-1">
                <a href={`/files/${f.id}`} target="_blank" rel="noopener" className="truncate font-semibold no-underline hover:underline">{f.name}</a>
                <span className="text-xs text-muted">{[fmtBytes(f.size), f.by && `added by ${f.by}`].filter(Boolean).join(' · ')}</span>
              </div>
              <label className="chk text-[13px]" title={clientSees ? 'The client can download it now' : 'The client sees it once the deliverable passes internal QA'}>
                <input type="checkbox" checked={f.clientVisible} disabled={!!busy || readOnly} onChange={(e) => run('Saving…', () => setAttachmentVisible(f.id, e.target.checked))} />Client can see
              </label>
              <a href={`/files/${f.id}?download`} className="btn btn-sm btn-ghost">Download</a>
              {!readOnly && <button type="button" className="btn btn-sm btn-ghost btn-danger" disabled={!!busy} onClick={() => { if (window.confirm(`Remove ${f.name}?`)) run('Removing…', () => deleteAttachment(f.id)) }}>Remove</button>}
            </li>
          ))}
        </ul>
      ) : <p className="sm m-0">{readOnly ? 'No files.' : 'No files yet. Attach briefs, designs, spreadsheets or anything else that goes with this deliverable (up to 25 MB each).'}</p>}
    </section>
  )
}
