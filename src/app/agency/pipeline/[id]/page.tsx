import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, eq, isNotNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { pipelineDeals, users, clients, onboardingSteps } from '@/db/schema'
import { requirePage, can } from '@/lib/perm'
import { LOST_REASONS, STAGES, stageOf, shortDay, today } from '@/lib/format'
import { PageHead } from '@/components/PageHead'
import { ServicePills, StagePill, TierPill } from '@/components/Pills'
import { AutoSubmit, Submit } from '@/components/Buttons'
import { DealForm } from '../DealForm'
import { moveDeal, loseDeal, linkDealClient } from '../actions'

const NEXT: Record<string, [string, string]> = { prospect: ['pitched', 'Mark pitched'], pitched: ['onboarding', 'They signed: start onboarding'], onboarding: ['active', 'Mark active'], lost: ['prospect', 'Back to prospect'] }

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePage('pipeline')
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const [deal, team, all] = await Promise.all([
    db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.id, id) }),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(isNotNull(users.agencyRole)),
    db.select({ id: clients.id, name: clients.name, slug: clients.slug, active: clients.active }).from(clients).orderBy(asc(clients.name)),
  ])
  if (!deal) notFound()
  const linked = deal.clientId ? all.find((c) => c.id === deal.clientId) : null
  const [ob] = linked ? await db.select({ total: sql<number>`count(*)::int`, done: sql<number>`count(done_at)::int`, waiting: sql<number>`count(*) filter (where owner = 'client' and done_at is null)::int` }).from(onboardingSteps).where(eq(onboardingSteps.clientId, linked.id)) : [null]
  // edit = Sales pipeline: Edit; admin = All clients: Edit (adding the client to the hub, archiving it)
  const next = NEXT[deal.stage], edit = can(me, 'pipeline', 'edit'), admin = can(me, 'clients', 'edit')
  return (
    <>
      <Link href="/agency/pipeline" className="crumbs">Pipeline</Link>
      <PageHead title={deal.name} note={
        <div className="-mt-3 mb-5 grid gap-2">
          <div className="flex flex-wrap items-center gap-1.5"><StagePill stage={deal.stage} /><TierPill tier={deal.tier} /><ServicePills services={deal.services} /></div>
          {deal.stage === 'lost' && <p className="sm m-0">Lost {shortDay(deal.lostOn)}{deal.lostReason ? ` · ${deal.lostReason}` : ''}</p>}
        </div>}>
        {edit && next && <form action={moveDeal.bind(null, deal.id)}><input type="hidden" name="stage" value={next[0]} /><Submit>{next[1]}</Submit></form>}
        {edit && <form action={moveDeal.bind(null, deal.id)}><AutoSubmit><select name="stage" defaultValue="" aria-label="Move to stage" className="w-auto"><option value="" disabled>Move to…</option>{STAGES.filter((s) => s.key !== 'lost' && s.key !== deal.stage).map((s) => <option key={s.key} value={s.key}>{s.one}</option>)}</select></AutoSubmit></form>}
      </PageHead>

      {edit && deal.stage !== 'lost' && (
        <details className="panel mb-4">
          <summary className="cursor-pointer font-semibold">{['prospect', 'pitched'].includes(deal.stage) ? 'They didn’t sign' : 'Mark lost'}</summary>
          <form action={loseDeal.bind(null, deal.id)} className="mt-4 grid gap-4 sm:grid-cols-3">
            <label>Why<select name="reason" required>{LOST_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
            <label>Date<input type="date" name="lostOn" defaultValue={today()} /></label>
            <label>Note<input name="note" maxLength={500} placeholder="Optional: what happened" /></label>
            {linked?.active && <label className="flex items-center gap-2 font-normal sm:col-span-3"><input type="checkbox" name="archive" disabled={!admin} /> Also archive {linked.name} in the hub (hides it everywhere; nothing is deleted){admin ? '' : ' · needs All clients: Edit'}</label>}
            <div><Submit>Mark lost</Submit></div>
          </form>
        </details>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <section className="panel">
            <h2>In the hub</h2>
            {linked ? (
              <>
                <p className="mb-3"><b>{linked.name}</b>{!linked.active && <span className="sm"> (archived)</span>}</p>
                <div className="flex flex-wrap gap-2"><Link className="btn btn-sm" href={`/agency/clients/${linked.slug}`}>Open account</Link><Link className="btn btn-sm" href={`/agency/clients/${linked.slug}/connections`}>Connections</Link><Link className="btn btn-sm" href={`/agency/clients/${linked.slug}/access`}>Portal access</Link></div>
              </>
            ) : (
              <>
                <p className="sm mb-3">Not in the hub yet. Add them to set up deliverables, connections and portal logins.</p>
                {admin ? <Link className="btn btn-primary btn-sm" href={`/agency/clients/new?deal=${deal.id}`}>Add to the hub</Link> : <p className="sm">Someone with All clients: Edit adds clients to the hub.</p>}
                {edit && <form action={linkDealClient.bind(null, deal.id)} className="mt-4 flex flex-wrap items-end gap-2">
                  <label className="min-w-56 flex-1">Or link a client already in the hub<select name="clientId" required defaultValue=""><option value="" disabled>Choose…</option>{all.map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (archived)'}</option>)}</select></label>
                  <Submit className="btn">Link</Submit>
                </form>}
              </>
            )}
          </section>
          {linked && ob && ob.total > 0 && (
            <section className="panel">
              <h2>Onboarding</h2>
              <p className="sm mb-2.5">{ob.done} of {ob.total} steps done · {ob.waiting} waiting on the client</p>
              <div className="progress mb-3"><i style={{ width: `${Math.round((ob.done / ob.total) * 100)}%` }} /></div>
              {deal.stage === 'onboarding' && <Link className="btn btn-sm" href={`/agency/clients/${linked.slug}/onboarding`}>Open onboarding</Link>}
            </section>
          )}
          <p className="sm">Stage: {stageOf(deal.stage).help.toLowerCase()} · added {shortDay(deal.createdAt)}</p>
        </div>
        <DealForm deal={deal} team={team} edit={edit} remove={admin} />
      </div>
    </>
  )
}
