import Link from 'next/link'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, clientMembers, onboardingSteps, pipelineDeals } from '@/db/schema'
import { requireClientAccess, requirePage, can, requireAgencyHub } from '@/lib/perm'
import { performance } from '@/lib/data'
import { KIND_LABEL, compact, isMkt, money } from '@/lib/format'
import { Stat } from '@/components/Stat'

const STAGES_SEO = [['Writing', ['planned', 'ready', 'drafting', 'qa_failed', 'changes_requested']], ['QA1', ['peer_qa']], ['QA2', ['internal_qa']], ['Final QA', ['final_qa']], ['Client', ['client_review']]] as const
const STAGES_MKT = [['Creating', ['planned', 'drafting', 'qa_failed', 'changes_requested']], ['Diego - QA', ['internal_qa']], ['Client', ['client_review']], ['To launch', ['approved', 'scheduled']]] as const

export default async function Overview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('clients')
  const { client } = await requireClientAccess(slug)
  const base = `/agency/clients/${slug}`
  const [items, [logins], perf, deal] = await Promise.all([
    db.select({ kind: contentItems.kind, status: contentItems.status, n: sql<number>`count(*)::int` }).from(contentItems).where(eq(contentItems.clientId, client.id)).groupBy(contentItems.kind, contentItems.status),
    db.select({ n: sql<number>`count(*)::int` }).from(clientMembers).where(eq(clientMembers.clientId, client.id)),
    performance(28),
    db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.clientId, client.id) }),
  ])
  const ob = deal?.stage === 'onboarding' ? await db.select({ owner: onboardingSteps.owner, doneAt: onboardingSteps.doneAt }).from(onboardingSteps).where(eq(onboardingSteps.clientId, client.id)) : []
  const S = perf.seo.get(client.id), A = perf.ads.get(client.id)
  const seo = client.contentTypes.filter((t) => !isMkt(t.kind)), mkt = client.contentTypes.filter((t) => isMkt(t.kind))
  const cnt = (mk: boolean, sts: readonly string[]) => items.filter((i) => isMkt(i.kind) === mk && sts.includes(i.status)).reduce((a, i) => a + i.n, 0)
  const checks = [[seo.length, 'Search Console', client.gscSite], [seo.length, 'Google Analytics 4', client.ga4Property],
    [mkt.length, 'An ad account', client.googleAdsCustomer || client.metaAdAccount || client.tiktokAdvertiserId], [1, 'Portal login', logins?.n]] as const
  const service = (title: string, list: typeof seo, stages: typeof STAGES_SEO | typeof STAGES_MKT, mk: boolean, note: string) => (
    <section className="panel">
      <h2>{title}</h2>
      {list.length ? <>
        <ul className="m-0 list-none p-0">{list.map((t) => <li key={t.kind} className="flex justify-between border-b border-line py-1.5 text-sm"><span>{KIND_LABEL[t.kind] ?? t.kind}</span><b>{t.target ? `${t.target}/mo` : '—'}</b></li>)}</ul>
        <div className={`mt-3 grid gap-2 ${stages.length > 4 ? 'grid-cols-5' : 'grid-cols-4'}`}>{stages.map(([l, sts]) => <div key={l} className="grid place-items-center rounded-lg border border-line py-2.5"><b className="font-display text-3xl font-normal">{cnt(mk, sts)}</b><span className="text-[12.5px] font-medium text-muted">{l}</span></div>)}</div>
        <p className="sm mt-3 mb-0">{note}</p>
      </> : <p className="sm">{client.name} doesn’t use this yet.{can(me, 'clients', 'edit') && <> Tick its deliverables on <Link href={`${base}/settings`}>Settings</Link>.</>}</p>}
    </section>
  )
  return (
    <>
      {deal?.stage === 'onboarding' && (
        <Link href={`${base}/onboarding`} className="panel mb-4 grid grid-cols-[auto_1fr_auto] items-center gap-4 no-underline hover:border-orange">
          <div className="grid"><b>Onboarding</b><span className="sm">{ob.length ? `${ob.filter((x) => x.doneAt).length} of ${ob.length} steps done · ${ob.filter((x) => x.owner === 'client' && !x.doneAt).length} waiting on the client` : 'No steps yet: start from the template'}</span></div>
          <div className="progress">{ob.length > 0 && <i style={{ width: `${Math.round((ob.filter((x) => x.doneAt).length / ob.length) * 100)}%` }} />}</div>
          <span className="btn btn-sm">Open →</span>
        </Link>
      )}
      <div className="stats grid-cols-2 lg:grid-cols-4">
        <Stat label="Google clicks · 28 days" value={compact(S?.clicks)} note="Search Console" />
        <Stat label="Leads from search" value={compact(S?.leads)} note="Google Analytics" />
        <Stat label="Ad spend · 28 days" value={A?.spend != null ? money(A.spend, A.currency) : '—'} note={A ? `${compact(A.conversions)} conversions` : 'No ad numbers'} />
        <Stat label="Portal logins" value={logins?.n ?? 0} note={<Link href={`${base}/access`}>Manage access</Link>} />
      </div>
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        {service('SEO', seo, STAGES_SEO, false, `Client approval: ${client.seoClientApproval ? 'on' : 'off'}`)}
        {service('Marketing', mkt, STAGES_MKT, true, `Client approval: ${client.marketingClientApproval ? 'on' : 'off'} · Report in portal: ${client.reportInPortal ? 'on' : 'off'}`)}
      </div>
      <section className="panel">
        <div className="mb-3 flex items-center justify-between"><h2 className="m-0">Setup checklist</h2><Link className="btn btn-sm" href={`${base}/connections`}>Connections</Link></div>
        <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
          {checks.filter(([need]) => need).map(([, label, ok]) => (
            <li key={label} className="flex min-h-12 items-center gap-2.5 rounded-lg bg-panel-2 px-3 text-sm">
              <span className={`grid size-5.5 flex-none place-items-center rounded-full text-xs font-extrabold ${ok ? 'bg-green-bg text-green' : 'bg-amber-bg text-amber'}`}>{ok ? '✓' : '!'}</span>{label}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
