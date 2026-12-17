import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { seoClient } from '@/lib/seoData'
import { runningAds } from '@/lib/adsData'
import { PLAT, shortUrl } from '@/lib/format'
import { LIVE, itemHref } from '@/lib/seo'
import { requirePage } from '@/lib/perm'

// landing pages: the address, whether it's live, and which running campaigns send people there
const norm = (u: string | null | undefined) => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[?#]/)[0].replace(/\/+$/, '')

export default async function Landing({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ f?: string }> }) {
  await requirePage('marketing')
  const { slug } = await params, sp = await searchParams
  const client = await seoClient(slug)
  const [pages, { ads }] = await Promise.all([db.select().from(contentItems).where(and(eq(contentItems.clientId, client.id), eq(contentItems.kind, 'landing'))), runningAds(client.id)])
  const f = ['live', 'coming'].includes(sp.f ?? '') ? sp.f! : 'all', isLive = (i: (typeof pages)[number]) => LIVE.includes(i.status)
  const all = pages.sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || (a.title || a.keyword || '').localeCompare(b.title || b.keyword || ''))
  const list = all.filter((i) => f === 'all' || (f === 'live' ? isLive(i) : !isLive(i)))
  const campaignsFor = (i: (typeof pages)[number]) => {
    const u = norm(i.liveUrl); if (!u) return []
    const m = new Map<string, { p: string; name: string; n: number }>()
    for (const a of ads) if (a.url && norm(a.url) === u) { const k = `${a.platform}|${a.campaign || 'Campaign'}`; const e = m.get(k) ?? { p: a.platform, name: a.campaign || 'Campaign', n: 0 }; e.n++; m.set(k, e) }
    return [...m.values()]
  }
  const base = `/marketing/clients/${slug}/landing`
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="chips" aria-label="Show">{([['all', 'All', all.length], ['live', 'Live', all.filter(isLive).length], ['coming', 'Not live', all.filter((i) => !isLive(i)).length]] as const).map(([k, l, c]) => <Link key={k} href={k === 'all' ? base : `${base}?f=${k}`} aria-current={f === k ? 'page' : undefined}>{l}<b>{c}</b></Link>)}</nav>
        <Link href={`/marketing/clients/${slug}/landing-pages/new`} className="btn btn-primary btn-sm">+ Add landing page</Link>
      </div>
      {list.length ? (
        <>
          <div className="panel overflow-x-auto p-1.5"><table className="table">
            <thead><tr><th>Landing page</th><th>Link</th><th>Live</th><th>Campaigns using it</th></tr></thead>
            <tbody>{list.map((i) => { const cs = campaignsFor(i)
              return (
                <tr key={i.id}>
                  <td><Link href={itemHref(i)} className="font-semibold no-underline hover:underline">{i.title || i.keyword || 'Untitled'}</Link></td>
                  <td>{i.liveUrl ? <a href={i.liveUrl} target="_blank" rel="noopener noreferrer" className="text-orange-soft">{shortUrl(i.liveUrl)}</a> : i.urlSlug ? <span className="sm">{shortUrl(client.website)}/{i.urlSlug} <i>(not live yet)</i></span> : <span className="sm">No address yet</span>}</td>
                  <td>{isLive(i) ? <span className="pill pill-green">Live</span> : <span className="pill">Not live</span>}</td>
                  <td>{cs.length ? <div className="flex flex-wrap gap-1.5">{cs.map((c) => <span key={c.p + c.name} className="pill normal-case tracking-normal"><b className="mr-1 text-orange-soft">{PLAT[c.p]}</b>{c.name}{c.n > 1 ? ` · ${c.n} ads` : ''}</span>)}</div> : <span className="sm">{isLive(i) ? (ads.length ? 'No running ads link here' : 'No ad numbers yet') : '—'}</span>}</td>
                </tr>) })}</tbody>
          </table></div>
          <p className="sm mt-2">Campaigns are matched from the ads running now (updated with each ad sync).</p>
        </>
      ) : <p className="panel text-center text-muted">{f === 'live' ? 'No live landing pages yet.' : f === 'coming' ? 'Every landing page is live.' : `No landing pages for ${client.name} yet.`}</p>}
    </>
  )
}
