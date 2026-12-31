import Link from 'next/link'
import { asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { db } from '@/db'
import { clients, onboardingSteps, pipelineDeals, users } from '@/db/schema'
import { requirePage, can, requireAgencyHub } from '@/lib/perm'
import { shortDay, today } from '@/lib/format'
import { ClientLogo } from '@/components/ClientLogo'
import { PageHead } from '@/components/PageHead'
import { Stat } from '@/components/Stat'
import { ServicePills, TierPill } from '@/components/Pills'
import { StepRow } from '@/components/StepRow'

const FILTERS = [['', 'All open'], ['team', 'Our team'], ['check', 'To check'], ['client', 'Waiting on client'], ['mine', 'Mine'], ['overdue', 'Overdue']] as const

export default async function AllOnboarding({ searchParams }: { searchParams: Promise<{ f?: string; done?: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('onboarding'), edit = can(me, 'onboarding', 'edit')
  const { f = '', done: showDone } = await searchParams
  const deals = await db.select().from(pipelineDeals).where(eq(pipelineDeals.stage, 'onboarding')).orderBy(asc(pipelineDeals.signedOn))
  const ids = deals.map((d) => d.clientId).filter(Boolean) as string[]
  const [steps, list, team] = await Promise.all([
    ids.length ? db.select().from(onboardingSteps).where(inArray(onboardingSteps.clientId, ids)).orderBy(asc(onboardingSteps.sort), asc(onboardingSteps.createdAt)) : [],
    ids.length ? db.select().from(clients).where(inArray(clients.id, ids)) : [],
    db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(isNotNull(users.agencyRole)),
  ])
  const t = today(), late = (s: (typeof steps)[number]) => !s.doneAt && !!s.due && s.due < t
  const open = steps.filter((s) => !s.doneAt)
  // a client's access step they've ticked is ours to check; until they tick it, it's waiting on them
  const toCheck = (s: (typeof steps)[number]) => s.owner === 'client' && s.kind !== 'questionnaire' && !!s.clientDoneAt && !s.doneAt
  const onClient = (s: (typeof steps)[number]) => s.owner === 'client' && !s.doneAt && !s.clientDoneAt
  const is = (k: string, s: (typeof steps)[number]) => !k || (k === 'team' && s.owner === 'team') || (k === 'check' && toCheck(s)) || (k === 'client' && onClient(s)) || (k === 'mine' && s.assigneeId === me.id) || (k === 'overdue' && late(s))
  const match = (s: (typeof steps)[number]) => (showDone || !s.doneAt) && is(f, s)
  const link = (k: string, d = showDone) => { const p = new URLSearchParams({ ...(k ? { f: k } : {}), ...(d ? { done: '1' } : {}) }); return `/agency/onboarding${p.size ? `?${p}` : ''}` }
  return (
    <>
      <PageHead title="Onboarding" />
      <div className="stats grid-cols-2 lg:grid-cols-4">
        <Stat label="Clients onboarding" value={deals.length} note={deals.some((d) => !d.clientId) ? `${deals.filter((d) => !d.clientId).length} not in the hub yet` : 'All in the hub'} />
        <Stat label="Our steps open" value={open.filter((s) => s.owner === 'team').length} note={`${open.filter((s) => s.owner === 'team' && !s.assigneeId).length} not assigned`} href={link('team')} />
        <Stat label="Connections to check" value={open.filter(toCheck).length} note="Access the client says they gave" href={link('check')} />
        <Stat label="Overdue" value={open.filter(late).length} note="Past their due date" href={link('overdue')} />
      </div>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <nav className="chips" aria-label="Filter">{FILTERS.map(([k, l]) => <Link key={k} href={link(k)} aria-current={f === k ? 'page' : undefined}>{l}<b>{open.filter((s) => is(k, s)).length}</b></Link>)}</nav>
        <Link href={link(f, showDone ? undefined : '1')} className="text-sm text-muted">{showDone ? 'Hide done steps' : 'Show done steps'}</Link>
      </div>
      {deals.map((d) => { const c = list.find((x) => x.id === d.clientId), mine = steps.filter((s) => s.clientId === d.clientId), shown = mine.filter(match)
        if (f && c && !shown.length) return null
        const doneN = mine.filter((s) => s.doneAt).length, waiting = mine.filter(onClient).length, checkN = mine.filter(toCheck).length
        return (
          <section key={d.id} className="panel mb-4">
            <div className="mb-3 grid items-center gap-3.5 md:grid-cols-[auto_minmax(0,1fr)_minmax(160px,240px)_auto]">
              {c ? <ClientLogo client={c} /> : <span />}
              <div className="grid gap-1.5"><b className="text-[17px]">{d.name}</b><div className="flex flex-wrap items-center gap-1.5"><TierPill tier={d.tier} /><ServicePills services={d.services} /><span className="sm">Signed {shortDay(d.signedOn)}</span></div></div>
              <div className="grid gap-1.5"><span className="sm">{doneN} of {mine.length} done{checkN ? ` · ${checkN} to check` : ''}{waiting ? ` · ${waiting} waiting on client` : ''}</span><div className="progress"><i style={{ width: `${Math.round((doneN / (mine.length || 1)) * 100)}%` }} /></div></div>
              {c ? <Link className="btn btn-sm" href={`/agency/clients/${c.slug}/onboarding`}>Open</Link> : can(me, 'clients', 'edit') ? <Link className="btn btn-sm" href={`/agency/clients/new?deal=${d.id}`}>Add to the hub</Link> : <span />}
            </div>
            {!c ? <p className="sm m-0">Not in the hub yet. Add them to start their onboarding steps.</p>
              : !mine.length ? <p className="sm m-0">No steps yet. <Link href={`/agency/clients/${c.slug}/onboarding`}>Start from the template</Link>.</p>
              : shown.length ? <ul className="m-0 grid list-none gap-2 p-0">{shown.map((s) => <StepRow key={s.id} step={s} team={team} from="all" overdue={late(s)} readOnly={!edit} />)}</ul>
              : <p className="sm m-0">Every step is done.</p>}
          </section>
        ) })}
      {!deals.length && <div className="panel text-center"><p className="font-bold">Nobody is onboarding right now.</p><p className="sm">Clients show here from when they’re added until their onboarding is done.</p></div>}
    </>
  )
}
