import { ClientLogo } from './ClientLogo'
import { Ext } from './seo'
import { shortUrl } from '@/lib/format'

type Item = { kind: string; keyword: string | null; title: string | null; body: string | null; content: string | null; metaDescription: string | null; category: string | null; cta: string | null; linkedUrl: string | null; docUrl: string | null }
type Client = { name: string; logoUrl: string | null; website: string | null }

// an ad, video or graphic: the facts, the file, and for ads how it could look in the feed or on Google
export function MarketingView({ i, client }: { i: Item; client: Client }) {
  const what = i.kind === 'video' ? 'video' : i.kind === 'graphic' ? 'design' : 'creative'
  const facts = [[i.kind === 'graphic' ? 'Used for' : 'Platform', i.category], i.kind === 'graphic' ? ['Size', i.cta] : i.kind === 'ad' ? ['Button', i.cta] : null].filter((x): x is [string, string] => !!x?.[1])
  const head = (
    <>
      <div className="pr-28 font-sans text-[28px] leading-tight font-bold">{i.keyword || i.title || 'Untitled'}</div>
      {facts.length > 0 && <div className="mt-3 flex flex-wrap gap-6">{facts.map(([k, v]) => <div key={k}><div className="text-[13px] font-medium text-muted">{k}</div><b>{v}</b></div>)}</div>}
      <p className="mt-4 mb-6">{i.docUrl ? <a href={i.docUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm">Open {what} file ↗</a> : <span className="sm">No {what} file linked yet.</span>}</p>
    </>
  )
  if (i.kind === 'ad') {
    const google = /google search/i.test(i.category || ''), host = shortUrl(i.linkedUrl || client.website || '').split('/')[0]
    return (
      <>
        {head}
        {i.linkedUrl && <p className="sm mb-4">Landing page: <Ext url={i.linkedUrl} /></p>}
        <div className="boxh">How the ad could look</div>
        {google ? (
          <div className="max-w-xl rounded-lg bg-white p-4 font-[arial,sans-serif] text-[#202124]">
            <div className="text-xs font-bold">Sponsored</div>
            <div className="mt-1 text-xs text-[#4d5156]">{client.name} · {host}</div>
            <div className="mt-1 text-lg text-[#1a0dab]">{i.title || 'Headline'}</div>
            <div className="mt-1 text-sm text-[#4d5156]">{[i.body, i.metaDescription].filter(Boolean).join(' ') || 'Ad text'}</div>
          </div>
        ) : (
          <div className="max-w-md overflow-hidden rounded-lg bg-white text-[#1c1e21]">
            <div className="flex items-center gap-2.5 p-3"><ClientLogo client={client} size={36} /><div><b className="text-sm">{client.name}</b><div className="text-xs text-[#65676b]">Sponsored</div></div></div>
            <p className="px-3 pb-3 text-sm whitespace-pre-line">{i.body || 'Ad text'}</p>
            <div className="grid h-56 place-items-center bg-[#e4e6eb] text-sm text-[#65676b]">Creative goes here</div>
            <div className="flex items-center justify-between gap-3 bg-[#f0f2f5] px-3 py-2.5"><div className="grid"><span className="text-[11px] uppercase text-[#65676b]">{host}</span><b className="text-sm">{i.title || 'Headline'}</b>{i.metaDescription && <span className="text-xs text-[#65676b]">{i.metaDescription}</span>}</div><span className="flex-none rounded-md bg-[#e4e6eb] px-3 py-1.5 text-sm font-semibold">{i.cta || 'Learn more'}</span></div>
          </div>
        )}
      </>
    )
  }
  const parts = [[i.kind === 'graphic' ? 'Text on the graphic' : 'Title', i.title], ['Brief', i.body], [i.kind === 'video' ? 'Script' : '', i.kind === 'video' ? i.content : null], ['Caption', i.metaDescription]].filter((x): x is [string, string] => !!x[1])
  return (
    <>
      {head}
      {parts.length ? parts.map(([k, v]) => <section key={k} className="mb-5"><div className="boxh">{k}</div><p className="whitespace-pre-line">{v}</p></section>) : <p className="text-muted">Nothing written yet.</p>}
    </>
  )
}
