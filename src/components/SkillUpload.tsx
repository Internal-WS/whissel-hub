'use client'
// Uploading a Claude skill (Agency Hub → Claude skills): its folder, or its .zip. A folder's files are sent with their
// paths inside the folder as their names, which the browser doesn't do on its own.
import { useRef, useState, useTransition } from 'react'

export function SkillUpload({ action, skill, label = 'Upload' }: { action: (fd: FormData) => Promise<void>; skill?: string; label?: string }) {
  const folder = useRef<HTMLInputElement>(null), zip = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState('')
  const [pending, start] = useTransition()

  const send = () => {
    const fd = new FormData()
    if (skill) fd.set('skill', skill)
    const z = zip.current?.files?.[0]
    if (z) fd.append('files', z, z.name)
    else for (const f of Array.from(folder.current?.files ?? [])) fd.append('files', f, f.webkitRelativePath || f.name)
    start(() => action(fd))
  }
  const choose = (which: 'folder' | 'zip') => {
    const files = Array.from((which === 'folder' ? folder : zip).current?.files ?? [])
    if (which === 'folder' && zip.current) zip.current.value = ''
    if (which === 'zip' && folder.current) folder.current.value = ''
    setPicked(!files.length ? '' : which === 'zip' ? files[0].name : `${files[0].webkitRelativePath.split('/')[0] || 'folder'} (${files.length} file${files.length === 1 ? '' : 's'})`)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={folder} type="file" multiple className="hidden" onChange={() => choose('folder')}
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)} />
      <input ref={zip} type="file" accept=".zip,.skill" className="hidden" onChange={() => choose('zip')} />
      <button type="button" className="btn" onClick={() => folder.current?.click()} disabled={pending}>Choose folder</button>
      <button type="button" className="btn" onClick={() => zip.current?.click()} disabled={pending}>Choose .zip</button>
      <span className="sm">{picked || 'Nothing chosen'}</span>
      <button type="button" className="btn btn-primary" onClick={send} disabled={!picked || pending}>{pending ? 'Uploading…' : label}</button>
    </div>
  )
}
