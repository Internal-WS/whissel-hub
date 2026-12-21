import Link from 'next/link'
import { and, count, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { requireAgency, can } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { newFromClientCount } from '@/lib/libraryData'
import { typesFor, KIND_PATH } from '@/lib/seo'
import { MKT_KINDS, shortUrl } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { PathTabs } from '@/components/PathTabs'
import { SubNavOnly } from '@/components/SubNavOnly'


export default async function MarketingClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [me, client] = await Promise.all([requireAgency(), seoClient(slug)])
  const base = `/marketing/clients/${slug}`, types = typesFor(client, 'marketing')
  const [counts, newPhotos] = await Promise.all([db.select({ kind: contentItems.kind, n: count() }).from(contentItems).where(and(eq(contentItems.clientId, client.id), inArray(contentItems.kind, MKT_KINDS))).groupBy(contentItems.kind), newFromClientCount(client.id)])
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <ClientLogo client={client} size={64} />
          <div><h1 className="m-0">{client.name}</h1>{client.website && <a href={client.website} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-sm text-orange-soft">{shortUrl(client.website)} ↗</a>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(me, 'clients', 'edit') && <Link className="btn btn-sm" href={`/agency/clients/${slug}/settings`}>Settings</Link>}
          <Link className="btn btn-sm" href={`/portal/${slug}`}>View as client</Link>
          <Link className="btn btn-sm btn-primary" href={`${base}/plan`}>Plan creative</Link>
        </div>
      </div>
      <PathTabs label={client.name} items={[
        { href: base, label: 'Overview' },
        { href: `${base}/running`, label: 'Ads' },
        { href: `${base}/landing`, label: 'Landing pages' },
        ...(client.leadsEnabled ? [{ href: `${base}/leads`, label: 'Leads', also: [`${base}/leads`] }] : []),
        { href: `${base}/report`, label: 'Report' },
        { href: `${base}/images`, label: <>Images{newPhotos ? <span className="pill pill-red ml-1.5 px-1.5 py-0" title="Client uploads not tagged yet">{newPhotos}</span> : null}</> },
        { href: `${base}/creative`, label: 'Creative', also: types.map((t) => `${base}/${KIND_PATH[t.kind]}`) },
      ]} />
      {!types.length && <p className="panel mb-4 text-muted">{client.name} has no marketing deliverables set. {can(me, 'clients', 'edit') && <Link href={`/agency/clients/${slug}/settings`} className="text-orange-soft">Choose them in Settings</Link>}</p>}
      <SubNavOnly base={base} segments={["creative"]}><PathTabs label="Creative" className="chips mb-5" items={[{ href: `${base}/creative`, label: 'Calendar' }, ...types.map((t) => ({ href: `${base}/${KIND_PATH[t.kind]}`, label: <>{t.label} <b className="ml-1 opacity-70">{counts.find((c) => c.kind === t.kind)?.n ?? 0}</b></> }))]} /></SubNavOnly>
      {children}
    </>
  )
}
