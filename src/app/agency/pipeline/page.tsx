import Link from 'next/link'
import { desc, sql } from 'drizzle-orm'
import { db } from '@/db'
import { pipelineDeals, onboardingSteps } from '@/db/schema'
import { STAGES, TIERS, daysAgo, shortDay } from '@/lib/format'
import { PageHead } from '@/components/PageHead'
import { Stat } from '@/components/Stat'
import { ServicePills, TierPill } from '@/components/Pills'
import { requirePage, can } from '@/lib/perm'

type Deal = typeof pipelineDeals.$inferSelect
const FILTERS = [['', 'All'], ['seo', 'SEO'], ['marketing', 'Marketing'], ...TIERS] as const
const LIMIT = 8

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ s?: string; all?: string }> }) {
  const me = await requirePage('pipeline')
  const { s = '', all } = await searchParams
  const [deals, steps] = await Promise.all([
    db.select().from(pipelineDeals).orderBy(desc(pipelineDeals.updatedAt)),
    db.select({ clientId: onboardingSteps.clientId, total: sql<number>`count(*)::int`, done: sql<number>`count(done_at)::int`, waiting: sql<number>`count(*) filter (where owner = 'client' and done_at is null)::int` }).from(onboardingSteps).groupBy(onboardingSteps.clientId),
  ])
  const list = deals.filter((d) => !s || (['low', 'mid', 'high'].includes(s) ? d.tier === s : d.services.includes(s)))
  const dateOf = (d: Deal) => String((d as Record<string, unknown>)[STAGES.find((x) => x.key === d.stage)!.date] ?? d.createdAt.toISOString())
  const by = (st: string) => list.filter((d) => d.stage === st).sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
  const lost90 = list.filter((d) => d.stage === 'lost' && (daysAgo(d.lostOn) ?? 999) <= 90)
  const href = (q: Record<string, string>) => { const p = new URLSearchParams(q); return `/agency/pipeline${p.size ? `?${p}` : ''}` }
  const line = (d: Deal) => ({
    prospect: `Added ${shortDay(d.createdAt)}`, pitched: `Pitched ${shortDay(d.pitchedOn)}`, onboarding: `Signed ${shortDay(d.signedOn)}`,
    active: `Active since ${shortDay(d.onboardedOn)}`, lost: `Lost ${shortDay(d.lostOn)}${d.lostReason ? ` · ${d.lostReason}` : ''}`,
  })[d.stage]
  return (
    <>
      <PageHead title="Pipeline">
        <nav className="chips" aria-label="Filter">{FILTERS.map(([k, l]) => <Link key={k} href={href(k ? { s: k } : {})} aria-current={s === k ? 'page' : undefined}>{l}</Link>)}</nav>
        {can(me, 'pipeline', 'edit') && <Link href="/agency/pipeline/new" className="btn btn-primary">+ Add prospect</Link>}
      </PageHead>
      <div className="stats grid-cols-2 lg:grid-cols-5">
        <Stat label="Prospects" value={by('prospect').length} note="Talking to them" />
        <Stat label="Pitched" value={by('pitched').length} note="Proposal sent" />
        <Stat label="Onboarding" value={by('onboarding').length} note="Being set up" />
        <Stat label="Active" value={by('active').length} note="Set up and running" />
        <Stat label="Lost · 90 days" value={lost90.length} note={`${by('lost').length} lost in all`} />
      </div>
      <div className="grid grid-flow-col auto-cols-[minmax(230px,1fr)] gap-4 overflow-x-auto pb-2">
        {STAGES.map((st) => { const arr = by(st.key), cut = ['active', 'lost'].includes(st.key) && !all && arr.length > LIMIT
          return (
            <section key={st.key} className="rounded-xl border border-line bg-white/[.02] p-3">
              <header className="mb-2.5 grid grid-cols-[1fr_auto] gap-x-2 px-0.5">
                <b className="flex items-center gap-2"><span className={`dot ${st.dot}`} />{st.label}</b>
                <span className="rounded-full border border-line bg-panel px-2.5 text-[13px] font-bold">{arr.length}</span>
                <small className="sm col-span-2">{st.help}</small>
              </header>
              <div className="grid gap-2">
                {(cut ? arr.slice(0, LIMIT) : arr).map((d) => { const ob = d.clientId ? steps.find((x) => x.clientId === d.clientId) : null
                  return (
                    <Link key={d.id} href={`/agency/pipeline/${d.id}`} className="grid gap-1.5 rounded-lg border border-line bg-panel p-3 no-underline hover:border-orange">
                      <div className="flex items-baseline justify-between gap-2"><b className="min-w-0">{d.name}</b><TierPill tier={d.tier} /></div>
                      <ServicePills services={d.services} />
                      <span className="sm">{line(d)}</span>
                      {d.stage === 'onboarding' && ob && <>
                        <div className="progress"><i style={{ width: `${Math.round((ob.done / (ob.total || 1)) * 100)}%` }} /></div>
                        <span className="sm">{ob.done} of {ob.total} steps done{ob.waiting ? ` · ${ob.waiting} waiting on client` : ''}</span>
                      </>}
                    </Link>
                  ) })}
                {!arr.length && <p className="sm m-1">{{ prospect: 'No prospects yet.', pitched: 'No proposals out.', onboarding: 'Nobody being set up.', active: 'Nobody yet.', lost: 'Nobody lost. Nice.' }[st.key]}</p>}
                {cut && <Link href={href({ ...(s ? { s } : {}), all: '1' })} className="p-1.5 text-center text-[13px] font-bold">Show all {arr.length}</Link>}
              </div>
            </section>
          ) })}
      </div>
    </>
  )
}
