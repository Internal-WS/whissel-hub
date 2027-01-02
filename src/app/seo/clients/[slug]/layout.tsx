import Link from 'next/link'
import { and, count, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, strategyComments } from '@/db/schema'
import { requireAgency, can, isSuperAdmin } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { newFromClientCount } from '@/lib/libraryData'
import { seoTypes, KIND_PATH } from '@/lib/seo'
import { SEO_KINDS, shortUrl } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { PathTabs } from '@/components/PathTabs'
import { SubNavOnly } from '@/components/SubNavOnly'


export default async function SeoClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [me, client] = await Promise.all([requireAgency(), seoClient(slug)])
  const base = `/seo/clients/${slug}`
  // only the tabs and deliverable types this person may open (Page access); each page checks again for itself
  const allTypes = seoTypes(client), types = allTypes.filter((t) => can(me, t.kind === 'gbp' ? 'gbp' : 'content'))
  const [counts, [open], newPhotos] = await Promise.all([
    db.select({ kind: contentItems.kind, n: count() }).from(contentItems).where(and(eq(contentItems.clientId, client.id), inArray(contentItems.kind, SEO_KINDS))).groupBy(contentItems.kind),
    db.select({ n: count() }).from(strategyComments).where(and(eq(strategyComments.clientId, client.id), eq(strategyComments.fromTeam, false), isNull(strategyComments.resolvedAt))),
    newFromClientCount(client.id),
  ])
  const typePaths = types.map((t) => `${base}/${KIND_PATH[t.kind]}`)
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <ClientLogo client={client} size={64} />
          <div>
            <h1 className="m-0">{client.name}{client.state !== 'active' && <span className="pill ml-3 align-middle font-sans text-sm">{client.state === 'lost' ? 'Lost' : 'Paused'}</span>}{client.privateTo && <span className="pill pill-orange ml-3 align-middle font-sans text-sm" title="Only you can see this client">Test</span>}</h1>
            {client.website && <a href={client.website} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-sm text-orange-soft">{shortUrl(client.website)} ↗</a>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isSuperAdmin(me) && <Link className="btn btn-sm" href={`/agency/clients/${slug}/settings`}>Settings</Link>}
          <Link className="btn btn-sm" href={`/portal/${slug}`}>View as client</Link>
          {can(me, 'calendar', 'edit') && <Link className="btn btn-sm btn-primary" href={`${base}/from-strategy`}>Choose from strategy</Link>}
        </div>
      </div>
      <PathTabs label={client.name} items={([
        can(me, 'clients') && { href: base, label: 'Overview' },
        can(me, 'analytics') && { href: `${base}/analytics`, label: 'Analytics' },
        can(me, 'calendar') && { href: `${base}/deliverables`, label: 'Deliverables', also: [...typePaths, `${base}/calendar`, `${base}/from-strategy`] },
        can(me, 'images') && { href: `${base}/images`, label: <>Images{newPhotos ? <span className="pill pill-red ml-1.5 px-1.5 py-0" title="Client uploads not tagged yet">{newPhotos}</span> : null}</> },
        can(me, 'strategy') && { href: `${base}/strategy`, label: <>Strategy{open?.n ? <span className="pill pill-orange ml-1.5 px-1.5 py-0" title="Open client comments">{open.n}</span> : null}</> },
        can(me, 'reports') && { href: `${base}/reports`, label: 'Reports', also: [`${base}/reports`] },
      ] as (Tab | false)[]).filter((x): x is Tab => !!x)} />
      {client.state !== 'active' && <p className="panel mb-4 text-muted">{client.name} is {client.state === 'lost' ? 'lost' : 'paused'}: off the main pages, and the AI doesn’t write for them. Their keywords wait in the queue until they’re active again.{isSuperAdmin(me) && <> <Link href={`/agency/clients/${slug}/settings`} className="text-orange-soft">Change in Settings</Link></>}</p>}
      {!allTypes.length && <p className="panel mb-4 text-muted">{client.name} has no SEO deliverables set. {isSuperAdmin(me) && <Link href={`/agency/clients/${slug}/settings`} className="text-orange-soft">Choose them in Settings</Link>}</p>}
      <SubNav base={base} groups={[
        [{ href: `${base}/deliverables`, label: 'All content' }],
        types.map((t) => ({ href: `${base}/${KIND_PATH[t.kind]}`, label: <>{t.label} <b className="ml-1 opacity-70">{counts.find((c) => c.kind === t.kind)?.n ?? 0}</b></> })),
        [{ href: `${base}/calendar`, label: 'Calendar' }],
      ]} />
      {children}
    </>
  )
}

type Tab = { href: string; label: React.ReactNode; also?: string[] }

// the content-type menu, only on the Deliverables pages: All content, then the types, then the calendar, as separate groups
function SubNav({ base, groups }: { base: string; groups: { href: string; label: React.ReactNode }[][] }) {
  return (
    <SubNavOnly base={base} segments={['deliverables', 'calendar', 'from-strategy']}>
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-[#141414] px-3 py-2.5">
        {groups.filter((g) => g.length).map((g, k) => (
          <div key={k} className={`flex items-center gap-4 ${k ? 'border-l border-line pl-4' : ''}`}>
            <PathTabs label={k === 1 ? 'Deliverable types' : 'Deliverables'} className="chips gap-2" items={g} />
          </div>
        ))}
      </div>
    </SubNavOnly>
  )
}
