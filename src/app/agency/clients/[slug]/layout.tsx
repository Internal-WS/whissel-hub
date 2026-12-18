import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { pipelineDeals } from '@/db/schema'
import { requireClientAccess, requirePage, can } from '@/lib/perm'
import { isMkt, shortUrl } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { StagePill, TierPill } from '@/components/Pills'
import { Tabs } from '@/components/Tabs'


export default async function ClientLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const me = await requirePage('clients')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const deal = await db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.clientId, client.id) })
  const seo = client.contentTypes.some((t) => !isMkt(t.kind)), mkt = client.contentTypes.some((t) => isMkt(t.kind))
  const base = `/agency/clients/${slug}`
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <ClientLogo client={client} size={64} />
          <div>
            <h1 className="m-0">{client.name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {deal && (can(me, 'pipeline') ? <Link href={`/agency/pipeline/${deal.id}`} className="no-underline"><StagePill stage={deal.stage} /></Link> : <StagePill stage={deal.stage} />)}
              <TierPill tier={deal?.tier} />
              {client.website && <a href={client.website} target="_blank" rel="noopener noreferrer" className="text-sm text-orange-soft">{shortUrl(client.website)} ↗</a>}
              {!client.active && <span className="pill pill-red">Archived</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {seo && <Link className="btn btn-sm" href={`/seo/clients/${slug}`}>SEO Hub</Link>}
          {mkt && can(me, 'marketing') && <Link className="btn btn-sm" href={`/marketing/clients/${slug}`}>Marketing Hub</Link>}
          <Link className="btn btn-sm" href={`/portal/${slug}`}>View as client</Link>
        </div>
      </div>
      {/* only the tabs this person may open (Page access) */}
      <Tabs base={base} label={client.name} items={([
        ['', 'Overview', true], ['onboarding', 'Onboarding', deal?.stage === 'onboarding' && can(me, 'onboarding')], ['questionnaire', 'Questionnaire', can(me, 'onboarding')], ['settings', 'Settings', can(me, 'clients', 'edit')],
        ['connections', 'Connections', can(me, 'analytics', 'edit')], ['access', 'Portal access', true],
      ] as [string, string, boolean][]).filter(([, , ok]) => ok).map(([k, l]) => [k, l] as [string, string])} />
      {children}
    </>
  )
}
