'use client'
// The article editor (Tiptap): headings, bold / italic / underline / strike, links, lists, quotes, dividers, tables, text
// alignment, and images from the client's photo library with alt text, position and size.
// It keeps the article as JSON in a hidden field (`name`) that is only sent once something changed; the server cleans
// it (src/lib/article.ts) before saving and writes the Markdown copy from it.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
import type { ArticleDoc } from '@/db/schema'
import { IMAGE_WIDTHS, safeHref, type ImageAlign } from '@/lib/article'
import { articleExtensions } from '@/lib/articleSchema'
import { pickerLibraryFor, uploadPhoto } from '@/actions/library'
import type { LibPhoto, LibTag } from '@/lib/libraryData'
import { ACCEPT, MAX_BYTES, filterPhotos, plural } from './library/shared'

const ALIGN_LABEL: Record<string, string> = { left: 'Left', center: 'Centre', right: 'Right' }
const noSubmit = (e: KeyboardEvent<HTMLInputElement>, then?: () => void) => { if (e.key === 'Enter') { e.preventDefault(); then?.() } }

export function ArticleEditor({ name, doc, clientId }: { name: string; doc: ArticleDoc | null; clientId: string }) {
  const field = useRef<HTMLInputElement>(null), initial = useRef(''), fileRef = useRef<HTMLInputElement>(null)
  const [note, setNote] = useState(''), [busy, setBusy] = useState(''), [link, setLink] = useState<string | null>(null), [picking, setPicking] = useState(false)
  const upload = useRef<(files: File[]) => void>(() => {})
  const content = useMemo(() => (doc ? { type: 'doc', content: doc.content } : ''), [doc])

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      ...articleExtensions,
      Placeholder.configure({ placeholder: 'Write the article here. Use the toolbar for headings, links and images.' }),
      CharacterCount,
    ],
    content,
    editorProps: {
      attributes: { class: 'article editor-body', 'aria-label': 'Article text' },
      transformPastedHTML(html) {
        if (/<img\b[^>]*\bsrc\s*=\s*["']?(?!\/media\/)/i.test(html)) setNote('Images pasted from somewhere else aren’t kept. Add them with “Upload image” or “From library”.')
        return html
      },
      handlePaste(_view, event) {
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return false
        upload.current(files)
        return true
      },
      handleDrop(view, event, _slice, moved) {
        const files = moved ? [] : [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        if (at != null) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at))))
        upload.current(files)
        return true
      },
    },
    onCreate: ({ editor: e }) => { initial.current = JSON.stringify(e.getJSON()) },
    onUpdate: ({ editor: e }) => {
      const f = field.current, json = JSON.stringify(e.getJSON())
      if (!f) return
      f.value = json
      if (json !== initial.current) f.name = name // sent with the form from now on
    },
  })

  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null
      let images = 0, noAlt = 0
      e.state.doc.descendants((n) => { if (n.type.name === 'image') { images++; if (!String(n.attrs.alt ?? '').trim()) noAlt++ } })
      return {
        block: [2, 3, 4, 5, 6].find((level) => e.isActive('heading', { level })) ?? 0,
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
        link: e.isActive('link'), href: String(e.getAttributes('link').href ?? ''),
        bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), quote: e.isActive('blockquote'),
        align: ['center', 'right', 'justify'].find((a) => e.isActive({ textAlign: a })) ?? 'left',
        image: e.isActive('image') ? (e.getAttributes('image') as { alt: string; align: ImageAlign; width: number }) : null,
        table: e.isActive('table'), undo: e.can().undo(), redo: e.can().redo(),
        words: (e.storage as unknown as { characterCount: { words: () => number } }).characterCount.words(), images, noAlt,
      }
    },
  })

  // put an image where the cursor is and select it, so its alt text box shows
  function insertImage(src: string, alt: string) {
    if (!editor) return
    editor.chain().focus().insertContent({ type: 'image', attrs: { src, alt, align: 'center', width: 100 } }).run()
    const { from } = editor.state.selection, doc = editor.state.doc
    let pos = -1
    doc.nodesBetween(Math.max(0, from - 3), Math.min(doc.content.size, from + 2), (n, p) => { if (n.type.name === 'image' && n.attrs.src === src) pos = p })
    if (pos >= 0) editor.commands.setNodeSelection(pos)
  }

  // photos go into the client's library (one per request, like the library page), then into the article
  upload.current = async (list: File[]) => {
    const files = list.filter((f) => f.type.startsWith('image/')).slice(0, 10), failed: string[] = []
    let added = 0
    for (const [n, file] of files.entries()) {
      setBusy(`Uploading ${n + 1} of ${files.length}…`)
      if (file.size > MAX_BYTES) { failed.push(`${file.name}: over 25 MB`); continue }
      const fd = new FormData()
      fd.set('file', file)
      try { const r = await uploadPhoto(clientId, fd); if (r.ok) { insertImage(r.full, ''); added++ } else failed.push(`${file.name}: ${r.why}`) } catch { failed.push(`${file.name}: the upload stopped`) }
    }
    setBusy('')
    setNote([added && `${plural(added, 'image')} added (also saved to the photo library). Give each one alt text.`, failed.length && `Couldn’t add ${failed.slice(0, 2).join('; ')}${failed.length > 2 ? '…' : ''}`].filter(Boolean).join(' '))
  }

  function applyLink() {
    if (!editor || link === null) return
    const typed = link.trim(), href = safeHref(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`)
    if (!href) { setNote('A link needs a web address (https://…), mailto: or tel:.'); return }
    const chain = editor.chain().focus()
    if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    else chain.extendMarkRange('link').setLink({ href }).run()
    setLink(null)
    setNote('')
  }

  const cmd = () => editor!.chain().focus()
  const btn = (label: ReactNode, title: string, run: () => void, on?: boolean, disabled = false) => (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={!editor || disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  )
  const sep = <span className="editor-sep" aria-hidden />

  return (
    <div className="editor">
      <div className="editor-bar" role="toolbar" aria-label="Formatting">
        <select aria-label="Text style" value={s?.block ?? 0} disabled={!editor} onChange={(e) => { const level = Number(e.target.value) as 2 | 3 | 4 | 5 | 6; (level ? cmd().setHeading({ level }) : cmd().setParagraph()).run() }}>
          <option value={0}>Paragraph</option><option value={2}>Heading 2</option><option value={3}>Heading 3</option><option value={4}>Heading 4</option>
          {(s?.block ?? 0) > 4 && <option value={s!.block}>Heading {s!.block}</option>}
        </select>
        {sep}
        {btn(<b>B</b>, 'Bold', () => cmd().toggleBold().run(), s?.bold)}
        {btn(<i>I</i>, 'Italic', () => cmd().toggleItalic().run(), s?.italic)}
        {btn(<u>U</u>, 'Underline', () => cmd().toggleUnderline().run(), s?.underline)}
        {btn(<s>S</s>, 'Strikethrough', () => cmd().toggleStrike().run(), s?.strike)}
        {btn('Link', s?.link ? 'Edit link' : 'Add link', () => setLink(s?.href || ''), s?.link || link !== null)}
        {sep}
        {btn('• List', 'Bulleted list', () => cmd().toggleBulletList().run(), s?.bullet)}
        {btn('1. List', 'Numbered list', () => cmd().toggleOrderedList().run(), s?.ordered)}
        {btn('Quote', 'Quote', () => cmd().toggleBlockquote().run(), s?.quote)}
        {btn('Line', 'Divider line', () => cmd().setHorizontalRule().run())}
        {sep}
        {(['left', 'center', 'right'] as const).map((a) => <span key={a}>{btn(ALIGN_LABEL[a], `Align text ${a === 'center' ? 'centre' : a}`, () => cmd().setTextAlign(a).run(), s?.align === a)}</span>)}
        {sep}
        {btn('Upload image', 'Upload an image', () => fileRef.current?.click(), undefined, !!busy)}
        {btn('From library', 'Choose an image from the photo library', () => setPicking(true))}
        {btn('Table', 'Add a table', () => cmd().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), undefined, s?.table)}
        {sep}
        {btn('Undo', 'Undo', () => cmd().undo().run(), undefined, !s?.undo)}
        {btn('Redo', 'Redo', () => cmd().redo().run(), undefined, !s?.redo)}
        <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) upload.current([...e.target.files]); e.target.value = '' }} />
      </div>

      {link !== null && (
        <div className="editor-sub">
          <span className="font-semibold">Link</span>
          <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { noSubmit(e, applyLink); if (e.key === 'Escape') setLink(null) }} placeholder="https://example.com/page" aria-label="Link address" inputMode="url" className="min-w-0 flex-1" />
          <button type="button" className="btn btn-sm btn-primary" onClick={applyLink}>Apply</button>
          {s?.link && <button type="button" className="btn btn-sm" onClick={() => { cmd().extendMarkRange('link').unsetLink().run(); setLink(null) }}>Remove link</button>}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLink(null)}>Cancel</button>
        </div>
      )}

      {s?.image && (
        <div className="editor-sub">
          <span className="font-semibold">Image</span>
          <input value={s.image.alt ?? ''} maxLength={250} onChange={(e) => editor?.chain().updateAttributes('image', { alt: e.target.value }).run()} onKeyDown={(e) => noSubmit(e)}
            placeholder="Alt text: what the image shows" aria-label="Alt text" className={`min-w-0 flex-1 ${!String(s.image.alt ?? '').trim() ? 'field-empty' : ''}`} />
          <span className="editor-seg" role="group" aria-label="Position">{(['left', 'center', 'right'] as const).map((a) => <span key={a}>{btn(ALIGN_LABEL[a], `Image on the ${a === 'center' ? 'centre' : a}`, () => editor!.chain().updateAttributes('image', { align: a }).run(), s.image!.align === a)}</span>)}</span>
          <span className="editor-seg" role="group" aria-label="Size">{IMAGE_WIDTHS.map((w) => <span key={w}>{btn(`${w}%`, `Image at ${w}% of the width`, () => editor!.chain().updateAttributes('image', { width: w }).run(), Number(s.image!.width) === w)}</span>)}</span>
          <button type="button" className="btn btn-sm btn-ghost btn-danger" onClick={() => cmd().deleteSelection().run()}>Remove</button>
        </div>
      )}

      {s?.table && (
        <div className="editor-sub editor-bar-sm" role="toolbar" aria-label="Table">
          <span className="font-semibold">Table</span>
          {btn('+ Row', 'Add a row below', () => cmd().addRowAfter().run())}
          {btn('+ Column', 'Add a column to the right', () => cmd().addColumnAfter().run())}
          {btn('Remove row', 'Remove this row', () => cmd().deleteRow().run())}
          {btn('Remove column', 'Remove this column', () => cmd().deleteColumn().run())}
          {btn('Header row', 'Turn the header row on or off', () => cmd().toggleHeaderRow().run())}
          {btn('Remove table', 'Remove the whole table', () => cmd().deleteTable().run())}
        </div>
      )}

      <EditorContent editor={editor} />
      {!editor && <div className="article editor-body text-muted">Loading the editor…</div>}

      <div className="editor-foot" aria-live="polite">
        <span>{s ? `${s.words.toLocaleString()} words` : ''}{s?.noAlt ? <span className="text-amber"> · {plural(s.noAlt, 'image')} missing alt text</span> : null}</span>
        <span>{busy || note}</span>
      </div>
      <input ref={field} type="hidden" defaultValue="" />
      {picking && <LibraryPicker clientId={clientId} onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); insertImage(p.full, p.alt) }} />}
    </div>
  )
}

// the client's photo library in a modal; click one to put it in the article
function LibraryPicker({ clientId, onPick, onClose }: { clientId: string; onPick: (p: LibPhoto) => void; onClose: () => void }) {
  const [data, setData] = useState<{ photos: LibPhoto[]; tags: LibTag[] } | null>(null), [q, setQ] = useState('')
  useEffect(() => { pickerLibraryFor(clientId).then(setData).catch(() => setData({ photos: [], tags: [] })) }, [clientId])
  useEffect(() => { const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  const shown = useMemo(() => (data ? filterPhotos(data.photos, data.tags, 'all', q) : []), [data, q])
  return (
    <div className="modal-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal modal-picker" role="dialog" aria-modal="true" aria-label="Choose an image">
        <button type="button" className="modal-x" onClick={onClose} aria-label="Close">×</button>
        <h2 className="mt-0 mb-3">Choose an image</h2>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => noSubmit(e)} placeholder="Search tags, descriptions, alt text" aria-label="Search photos" className="mb-3" />
        <div className="picker-body">
          {!data ? <p className="sm">Loading…</p> : !shown.length ? <p className="sm">{data.photos.length ? 'No photos match.' : 'The library is empty. Use “Upload image” instead.'}</p> : (
            <div className="lib-grid lib-grid-sm">
              {shown.map((p) => (
                <button key={p.id} type="button" className="lib-card" onClick={() => onPick(p)} title={p.description || p.alt || p.originalName}>
                  <span className="lib-thumb"><img src={p.preview} alt={p.alt} loading="lazy" /></span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
