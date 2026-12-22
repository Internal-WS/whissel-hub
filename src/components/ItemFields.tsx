'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import type { ArticleDoc } from '@/db/schema'
import { INTENTS, hasIntent } from '@/lib/seo'

// the editor (Tiptap) is only downloaded when an edit form opens, so viewing a deliverable stays light.
// Saving before it has loaded leaves the article as it was (the form only sends the article once it's edited).
const ArticleEditor = dynamic(() => import('./ArticleEditor').then((m) => m.ArticleEditor), {
  ssr: false,
  loading: () => <div className="editor"><div className="article editor-body text-muted">Loading the editor…</div></div>,
})

type Item = Partial<Record<'keyword' | 'intent' | 'title' | 'h1' | 'category' | 'body' | 'cta' | 'content' | 'metaTitle' | 'metaDescription' | 'urlSlug' | 'linkedUrl' | 'docUrl' | 'liveUrl' | 'refreshStatus' | 'indexStatus' | 'period', string | null>> & { slot?: number | null }

// a text box with a live character count against the ideal length (green inside it, amber outside)
function Counted({ name, label, ideal, rows, value }: { name: string; label: string; ideal: [number, number]; rows?: number; value: string }) {
  const [v, setV] = useState(value), n = v.trim().length, ok = n >= ideal[0] && n <= ideal[1]
  return (
    <label>
      <span className="flex justify-between"><span>{label}</span><span className={`text-xs font-semibold ${!n ? 'text-muted' : ok ? 'text-green' : 'text-amber'}`}>{n} / {ideal[0]}–{ideal[1]}</span></span>
      {rows ? <textarea name={name} rows={rows} value={v} onChange={(e) => setV(e.target.value)} /> : <input name={name} value={v} onChange={(e) => setV(e.target.value)} />}
    </label>
  )
}

const Sel = ({ name, opts, value }: { name: string; opts: (string | [string, string])[]; value: string }) => (
  <select name={name} defaultValue={value}>{opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option> })}</select>
)

// the edit fields for one deliverable (add and edit). Pages and articles use the editor (doc = the article to start from).
// workflows = the ones it may be on (Content creation or Content refresh), shown while it can still change
type Props = { kind: string; i?: Item; keywordLabel?: string; clientId: string; doc?: ArticleDoc | null; workflows?: { key: string; name: string }[]; workflow?: string }
export function ItemFields({ kind, i = {}, keywordLabel, clientId, doc = null, workflows, workflow }: Props) {
  const v = (k: keyof Item) => String(i[k] ?? ''), month = i.period ? i.period.slice(0, 7) : ''
  if (kind === 'gbp') return (
    <>
      <div className="grid gap-4 sm:grid-cols-2"><label>Month<input type="month" name="period" defaultValue={month} /></label><label>Post #<Sel name="slot" opts={['1', '2', '3', '4']} value={String(i.slot ?? 1)} /></label></div>
      <div className="grid gap-4 sm:grid-cols-2"><label>Type<Sel name="category" opts={['Services', 'Blog', 'Offer', 'Event', 'Update']} value={v('category') || 'Services'} /></label>
        <label>Button<Sel name="cta" opts={['Contact Us', 'Book', 'Learn more', 'Call now', 'Order online', 'Sign up']} value={v('cta') || 'Contact Us'} /></label></div>
      <Counted name="body" label="Post copy" ideal={[100, 1500]} rows={7} value={v('body')} />
      <label>Linked page<input name="linkedUrl" inputMode="url" placeholder="https://" defaultValue={v('linkedUrl')} /></label>
      <label>Live post link(s) <span className="sm">one per line if it was posted to several locations</span><textarea name="liveUrl" rows={3} defaultValue={v('liveUrl')} /></label>
    </>
  )
  const name = (label: string, ph: string) => <div className="grid gap-4 sm:grid-cols-2"><label>{label}<input name="keyword" defaultValue={v('keyword')} placeholder={ph} /></label><label>Month<input type="month" name="period" defaultValue={month} /></label></div>
  const file = (label: string) => <label><span>{label} <span className="sm font-normal">Google Drive, Canva, Frame.io…</span></span><input name="docUrl" inputMode="url" placeholder="https://" defaultValue={v('docUrl')} /></label>
  const live = (label = 'Live link') => <label>{label}<input name="liveUrl" inputMode="url" placeholder="https://" defaultValue={v('liveUrl')} /></label>
  if (kind === 'ad') return (
    <>
      {name('Ad name / campaign', 'e.g. Winter physio promo')}
      <div className="grid gap-4 sm:grid-cols-2"><label>Platform<Sel name="category" opts={[['', '—'], 'Meta (Facebook & Instagram)', 'Google Search', 'Google Display', 'YouTube', 'LinkedIn', 'TikTok']} value={v('category')} /></label>
        <label>Button<Sel name="cta" opts={['Learn more', 'Book now', 'Shop now', 'Sign up', 'Contact us', 'Get quote', 'Call now', 'Download']} value={v('cta') || 'Learn more'} /></label></div>
      <Counted name="title" label="Headline" ideal={[10, 40]} value={v('title')} />
      <Counted name="body" label="Ad text" ideal={[40, 125]} rows={4} value={v('body')} />
      <Counted name="metaDescription" label="Description" ideal={[20, 90]} rows={2} value={v('metaDescription')} />
      <label>Landing page<input name="linkedUrl" inputMode="url" placeholder="https://" defaultValue={v('linkedUrl')} /></label>
      {file('Creative files')}{live('Live ad link')}
    </>
  )
  if (kind === 'video') return (
    <>
      {name('Video name', 'e.g. Meet the team reel')}
      <div className="grid gap-4 sm:grid-cols-2"><label>Platform<Sel name="category" opts={[['', '—'], 'Instagram Reels', 'TikTok', 'YouTube', 'YouTube Shorts', 'Facebook', 'LinkedIn', 'Website']} value={v('category')} /></label><label>Title / caption headline<input name="title" defaultValue={v('title')} /></label></div>
      <label>Brief<textarea name="body" rows={3} defaultValue={v('body')} /></label>
      <label><span>Script <span className="sm font-normal">scene by scene, with on-screen text</span></span><textarea name="content" rows={12} defaultValue={v('content')} /></label>
      <Counted name="metaDescription" label="Caption" ideal={[50, 300]} rows={3} value={v('metaDescription')} />
      {file('Video file')}{live()}
    </>
  )
  if (kind === 'graphic') return (
    <>
      {name('Graphic name', 'e.g. Holiday hours post')}
      <div className="grid gap-4 sm:grid-cols-2"><label>Used for<Sel name="category" opts={[['', '—'], 'Social post', 'Story', 'Ad creative', 'Website banner', 'Email header', 'Print']} value={v('category')} /></label><label>Size<input name="cta" defaultValue={v('cta')} placeholder="1080 × 1350" /></label></div>
      <label>Text on the graphic<input name="title" defaultValue={v('title')} /></label>
      <label>Brief<textarea name="body" rows={3} defaultValue={v('body')} /></label>
      {file('Design file')}{live()}
    </>
  )
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2"><label>{keywordLabel ?? (kind === 'location' ? 'Area / neighbourhood' : kind === 'landing' ? 'Campaign / offer' : 'Target keyword')}<input name="keyword" defaultValue={v('keyword')} /></label><label>Month<input type="month" name="period" defaultValue={month} /></label></div>
      {hasIntent(kind) && <label><span>Search intent <span className="sm font-normal">chosen with the client when the keyword is planned</span></span><Sel name="intent" opts={[['', '—'], ...INTENTS.map(([k, l]) => [k, l] as [string, string])]} value={v('intent')} /></label>}
      <label>Page title<input name="title" defaultValue={v('title')} /></label>
      {kind !== 'landing' && <label><span>H1 <span className="sm font-normal">the headline at the top of the page</span></span><input name="h1" defaultValue={v('h1')} /></label>}
      {workflows && workflows.length > 1 && <label>Workflow<Sel name="workflow" opts={workflows.map((w) => [w.key, w.name])} value={workflow ?? workflows[0].key} /><span className="sm font-normal">Content refresh is for updating a page that’s already live: it skips the client’s approval.</span></label>}
      {kind === 'blog' && <label>Category<input name="category" defaultValue={v('category')} /></label>}
      <label>Brief or notes for the writer<textarea name="body" rows={3} defaultValue={v('body')} /></label>
      <div className="grid gap-1.5 text-sm font-semibold"><span>Article</span><ArticleEditor name="contentJson" doc={doc} clientId={clientId} /></div>
      <Counted name="metaTitle" label="Meta title" ideal={[30, 60]} value={v('metaTitle')} />
      <Counted name="metaDescription" label="Meta description" ideal={[120, 160]} rows={2} value={v('metaDescription')} />
      <label>URL slug<input name="urlSlug" defaultValue={v('urlSlug')} placeholder="family-go-karting-budget" /></label>
      <label>Live URL<input name="liveUrl" inputMode="url" placeholder="https://" defaultValue={v('liveUrl')} /></label>
      {kind === 'landing' && file('Design or copy doc')}
      <div className="grid gap-4 sm:grid-cols-2">
        <label>Indexing<Sel name="indexStatus" opts={[['unknown', 'Not checked'], ['pending', 'Pending'], ['indexed', 'Indexed'], ['not_indexed', 'Not indexed'], ['quota_exceeded', 'Quota exceeded']]} value={v('indexStatus') || 'unknown'} /></label>
        {kind === 'blog' && <label>Page refresh<Sel name="refreshStatus" opts={[['', '—'], 'Implemented', 'Optimized']} value={v('refreshStatus')} /></label>}
      </div>
    </>
  )
}
