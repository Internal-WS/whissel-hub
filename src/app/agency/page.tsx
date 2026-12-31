import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { clientOverview, onboardingClientCount } from '@/lib/data'
import { requirePage, can, requireAgencyHub } from '@/lib/perm'
import { PLAT, shortUrl } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { PageHead } from '@/components/PageHead'
import { Stat } from '@/components/Stat'
import { TierPill } from '@/components/Pills'
import { RowLink } from '@/components/Buttons'
import { LivePhotos } from '@/components/library/LivePhotos'
import { liveRun } from '@/lib/liveImagesRun'
import { sql } from 'drizzle-orm'
import { contentImages, contentItems } from '@/db/schema'

const FILTERS = [['', 'All clients'], ['seo', 'SEO'], ['marketing', 'Marketing'], ['both', 'Both']] as const

export default async function AllClients({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('clients')
  const { s = '' } = await searchParams
  const [rows, hidden, off] = await Promise.all([clientOverview(), onboardingClientCount(), db.select().from(clients).where(eq(clients.active, false)).orderBy(clients.name)])
  const match = (r: (typeof rows)[number], f: string) =>
    f === 'seo' ? r.seo.length > 0 : f === 'marketing' ? r.mkt.length > 0 : f === 'both' ? r.seo.length > 0 && r.mkt.length > 0 : f === 'gaps' ? r.gaps.length > 0 : true
  const list = rows.filter((r) => match(r, s))
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0)
  const gaps = rows.filter((r) => r.gaps.length).length
  // Photos from live pages: per client, live deliverables with no photo (blogs, and every type but GBP posts)
  const live = await db.select({ id: clients.id, name: clients.name,
    blogs: sql<number>`count(*) filter (where ${contentItems.kind} = 'blog')::int`, all: sql<number>`count(*)::int` })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(sql`${clients.active} and ${contentItems.kind} <> 'gbp' and ${contentItems.liveUrl} ~* '^https?://' and not exists (select 1 from ${contentImages} where ${contentImages.itemId} = ${contentItems.id})`)
    .groupBy(clients.id, clients.name).orderBy(clients.name)
  return (
    <>
      <PageHead title="All clients" note={hidden ? <Link href="/agency/onboarding" className="-mt-3 mb-4 inline-block text-[13px] text-muted no-underline hover:text-orange-soft">{hidden} client{hidden === 1 ? ' is' : 's are'} onboarding and hidden here · see Onboarding →</Link> : null}>
        {can(me, 'clients', 'edit') && <Link href="/agency/clients/new" className="btn btn-primary">+ Add client</Link>}
      </PageHead>
      <div className="stats grid-cols-1 sm:grid-cols-3">
        <Stat label="Active clients" value={rows.length} note={`${rows.filter((r) => r.seo.length && r.mkt.length).length} use both hubs`} />
        <Stat label="SEO clients" value={rows.filter((r) => r.seo.length).length} note={`${sum((r) => r.seoOpen)} deliverables in progress`} />
        <Stat label="Marketing clients" value={rows.filter((r) => r.mkt.length).length} note={`${sum((r) => r.mktOpen)} creative in progress`} />
      </div>
      {live.length > 0 && <LivePhotos options={live} initial={liveRun()} />}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <nav className="chips" aria-label="Filter">
          {FILTERS.map(([k, l]) => <Link key={k} href={k ? `/agency?s=${k}` : '/agency'} aria-current={s === k ? 'page' : undefined}>{l}<b>{rows.filter((r) => match(r, k)).length}</b></Link>)}
        </nav>
        {gaps > 0 && <Link href={s === 'gaps' ? '/agency' : '/agency?s=gaps'} className={`pill pill-amber px-3 py-1.5 text-[13px] normal-case tracking-normal no-underline ${s === 'gaps' ? 'ring-2 ring-amber' : ''}`}>{gaps} need setup</Link>}
      </div>
      <div className="panel overflow-x-auto p-1.5">
        <table className="table">
          <thead><tr><th>Client</th><th>Tier</th><th>Services</th><th>Ads running</th><th>Setup</th><th>Portal</th><th aria-label="Open" /></tr></thead>
          <tbody>
            {list.map((r) => (
              <RowLink key={r.c.id} href={`/agency/clients/${r.c.slug}`}>
                <td className="h-16"><div className="flex items-center gap-3"><ClientLogo client={r.c} /><div className="grid min-w-0 gap-0.5"><Link href={`/agency/clients/${r.c.slug}`} className="font-bold no-underline hover:underline">{r.c.name}</Link>{r.c.website && <span className="text-xs text-muted">{shortUrl(r.c.website)}</span>}</div></div></td>
                <td>{r.deal?.tier ? <TierPill tier={r.deal.tier} /> : <span className="sm">—</span>}</td>
                <td><span className="flex gap-1.5">{r.seo.length > 0 && <span className="pill pill-orange">SEO</span>}{r.mkt.length > 0 && <span className="pill pill-blue">Marketing</span>}</span></td>
                <td>{r.running.some((x) => x.n) ? r.running.filter((x) => x.n).map((x) => <span key={x.platform} className="mr-3 whitespace-nowrap">{PLAT[x.platform]} <b>{x.n}</b></span>) : <span className="sm">{r.mkt.length ? (r.plats.length ? 'Paused' : 'No ad accounts') : '—'}</span>}</td>
                <td>{r.gaps.length ? <span className="text-[13px] font-semibold text-amber" title={`Missing ${r.gaps.join(', ')}`}>! Missing {r.gaps.length > 1 ? `${r.gaps.length} links` : r.gaps[0]}</span> : <span className="text-[13px] font-semibold text-green">✓ Connected</span>}</td>
                <td className="text-[13px] text-muted">{r.logins ? `${r.logins} login${r.logins > 1 ? 's' : ''}` : '—'}</td>
                <td className="w-6 text-right text-xl text-muted" aria-hidden>›</td>
              </RowLink>
            ))}
            {!list.length && <tr><td colSpan={7} className="py-10 text-center text-muted">No clients match.</td></tr>}
          </tbody>
        </table>
      </div>
      {off.length > 0 && <details className="panel mt-4 p-0 [&[open]>summary]:border-b [&[open]>summary]:border-line">
        <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5"><b>Not active</b><span className="pill">{off.length}</span><span className="sm ml-auto">Hidden from the hub. Turn one back on in its Settings.</span></summary>
        <ul className="grid gap-1 p-2">{off.map((c) => (
          <li key={c.id}><Link href={`/agency/clients/${c.slug}/settings`} className="flex items-center gap-3 rounded-lg px-3 py-2 no-underline hover:bg-panel-2"><ClientLogo client={c} size={28} /><b className="truncate">{c.name}</b>{c.website && <span className="text-xs text-muted">{shortUrl(c.website)}</span>}<span className="ml-auto text-[13px] text-orange-soft">Settings →</span></Link></li>))}</ul>
      </details>}
    </>
  )
}
