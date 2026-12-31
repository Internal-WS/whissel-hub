import { and, asc, isNotNull, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { qaChecklists, users } from '@/db/schema'
import { requireSuperAdminPage } from '@/lib/perm'
import { can } from '@/lib/access'
import { flows } from '@/lib/workflow'
import { liveFlows, ownerText, type Flow } from '@/lib/flow'
import { personName, statusLabel } from '@/lib/seo'
import { KIND_LABEL } from '@/lib/format'
import Link from 'next/link'
import { PageHead } from '@/components/PageHead'
import { WorkflowMap, type MapStep } from '@/components/WorkflowMap'
import { Submit } from '@/components/Buttons'
import { saveStepOwner, saveChecklist } from './actions'

const TYPE: Record<string, string> = { work: 'Work', review: 'QA check', client: 'Client', ship: 'Publishing', done: 'Done' }

// the SEO workflows: their steps, who does each QA check, where a pass or a send-back goes, and the checklists.
// Super admins only. Marketing deliverables aren't on a workflow yet (writer → Diego → client).
// strategies and monthly reports have workflows too (stage 3), though they aren't deliverable types
const kindLabel = (k: string) => ({ strategy: 'Strategies', report: 'Monthly reports' } as Record<string, string>)[k] ?? KIND_LABEL[k] ?? k

export default async function Workflows({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireSuperAdminPage()
  // the map is the first view; the settings are ?view=settings
  const map = (await searchParams).view !== 'settings'
  const [all, team, lists] = await Promise.all([
    flows(),
    db.select({ id: users.id, name: users.name, email: users.email, agencyRole: users.agencyRole, pageAccess: users.pageAccess }).from(users)
      .where(and(isNotNull(users.agencyRole), isNull(users.deactivatedAt))).orderBy(asc(users.name), asc(users.email)),
    db.select().from(qaChecklists),
  ])
  const live = liveFlows(all)
  const who = (id: string) => personName(team.find((p) => p.id === id)) || 'Someone no longer on the team'
  const signs = (p: (typeof team)[number]) => can(p, 'qa', 'signoff')
  // checklists: one per type and checklist step, shared by every workflow with that step
  const kinds = [...new Set(live.flatMap((f) => f.kinds))]
  const stages = [...new Map(live.flatMap((f) => f.steps.filter((s) => s.stepType === 'review' && s.checklist).map((s) => [s.key, s.label] as const))).entries()]
  const items = (kind: string, stage: string) => lists.find((l) => l.kind === kind && l.stage === stage)?.items ?? []
  const views = (
    <nav className="chips" aria-label="View">
      <Link href="/agency/workflows" aria-current={map ? 'page' : undefined}>Map</Link>
      <Link href="/agency/workflows?view=settings" aria-current={map ? undefined : 'page'}>Settings</Link>
    </nav>
  )
  if (map) {
    // what the map shows for a step of a stored workflow, read live from the settings: its people (names, or "anyone
    // but the writer"), how long its checklist is for that workflow's types, and whether the live version still has it
    const step = (key: string, stepKey: string): MapStep => {
      const f = live.find((x) => x.key === key), s = f?.steps.find((x) => x.key === stepKey)
      if (!f || !s) return { who: null, checks: null, gone: true }
      const names = s.owner.rule === 'users' ? ownerText(s, who) : s.owner.rule === 'signoff_not_author' ? 'anyone but the writer' : null
      const counts = s.stepType === 'review' && s.checklist ? [...new Set(f.kinds.map((k) => items(k, s.key).length))].sort((a, b) => a - b) : []
      const checks = !counts.length ? null : counts.length === 1 ? (counts[0] ? `${counts[0]}-item checklist` : 'no checklist yet') : `${counts[0]}–${counts[counts.length - 1]}-item checklists`
      return { who: names, checks, gone: false }
    }
    return (
      <>
        <PageHead title="Workflows">{views}</PageHead>
        <p className="mb-5 max-w-[90ch] text-sm text-muted">The whole SEO process on one map. The QA steps of Content creation, Content refresh, GBP posts, strategies and monthly reports read the settings (who does each check and its checklist), so they change as soon as you save a change on Settings. The rest is how the hub runs now, with what isn’t built yet marked planned.</p>
        <WorkflowMap step={step} />
      </>
    )
  }
  return (
    <>
      <PageHead title="Workflows">{views}</PageHead>
      <div className="mb-5 grid max-w-[90ch] gap-1.5 text-sm text-muted">
        <p className="m-0">The steps SEO deliverables, strategies and monthly reports go through. A QA check passes it to the next step or sends it back to the writer with a note. Passing or sending back takes <b className="text-ink">QA: Sign off</b> on Page access as well as being one of the step’s people.</p>
        <p className="m-0">Clients who don’t approve SEO work skip the client step. Marketing deliverables keep their own order for now: writer → Diego → client.</p>
      </div>
      {live.map((f) => <FlowPanel key={f.id} f={f} who={who} same={(s) => live.every((g) => g.steps.every((x) => x.key !== s.key || x.stepType !== 'review' || JSON.stringify(x.owner) === JSON.stringify(s.owner)))} team={team.map((p) => ({ id: p.id, name: personName(p), signs: signs(p) }))} />)}
      {kinds.length > 0 && stages.length > 0 && (
        <section className="panel" id="checklists">
          <h2>Checklists</h2>
          <p className="sm">Every box has to be ticked to pass. Each type has one list per check, used on every workflow with that check (a blog’s QA1 list is the same on Content creation and Content refresh). One item per line.</p>
          <div className="grid">
            {kinds.map((k) => (
              <details key={k} className="border-t border-line py-2.5">
                <summary className="cursor-pointer"><b>{kindLabel(k)}</b><span className="sm"> · {stages.map(([key, label]) => `${label}: ${items(k, key).length}`).join(' · ')}</span></summary>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {stages.map(([key, label]) => (
                    <form key={key} action={saveChecklist.bind(null, k, key)} className="grid content-start gap-2">
                      <label>{label}<textarea name="items" rows={9} defaultValue={items(k, key).join('\n')} /></label>
                      <div><Submit className="btn btn-sm">Save the {label} list</Submit></div>
                    </form>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

function FlowPanel({ f, who, same, team }: { f: Flow; who: (id: string) => string; same: (s: Flow['steps'][number]) => boolean; team: { id: string; name: string; signs: boolean }[] }) {
  const label = (id: string) => f.steps.find((s) => s.id === id)?.label ?? '?'
  return (
    <section id={`flow-${f.key}`} className="panel mb-5 scroll-mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0">{f.name}</h2>
        <span className="sm">{f.kinds.length ? f.kinds.map(kindLabel).join(', ') : 'Chosen when adding or editing a page, for one that’s already live'}{f.version > 1 ? ` · version ${f.version}` : ''}</span>
      </div>
      {f.description && <p className="sm mb-0">{f.description}</p>}
      <ol className="m-0 mt-3 grid list-none p-0">
        {f.steps.map((s, n) => {
          const moves = f.moves.filter((m) => m.fromStep === s.id)
          return (
            <li key={s.id} className="grid gap-x-4 gap-y-1 border-t border-line py-2.5 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)_minmax(0,1.4fr)]">
              <div><b>{n + 1}. {s.label}</b><div className="text-xs text-muted">{TYPE[s.stepType] ?? s.stepType}{s.checklist ? ' · checklist' : ''}{s.optional ? ' · skipped for clients who don’t approve' : ''}</div></div>
              <div className="text-sm text-muted">{s.statuses.map((x) => statusLabel(x)).join(', ')}</div>
              <div className="grid gap-1 text-sm">
                <span><b>{ownerText(s, who)}</b></span>
                {moves.length > 0 && <span className="text-muted">{moves.map((m) => `${m.label} → ${label(m.toStep)}`).join(' · ')}</span>}
                {s.stepType === 'review' && (
                  <details>
                    <summary className="cursor-pointer font-semibold">Change who does {s.label}</summary>
                    <form action={saveStepOwner.bind(null, s.id)} className="mt-2 grid gap-2">
                      <label className="chk"><input type="radio" name="rule" value="signoff_not_author" defaultChecked={s.owner.rule !== 'users'} className="w-auto min-h-0" />Anyone with QA sign-off except the writer</label>
                      <label className="chk"><input type="radio" name="rule" value="users" defaultChecked={s.owner.rule === 'users'} className="w-auto min-h-0" />Only these people</label>
                      <div className="grid gap-1.5 pl-6 sm:grid-cols-2">
                        {team.map((p) => <label key={p.id} className="chk"><input type="checkbox" name="user" value={p.id} defaultChecked={s.owner.users?.includes(p.id)} />{p.name}{!p.signs && <span className="font-normal text-muted"> (no QA sign-off yet)</span>}</label>)}
                      </div>
                      <label className="chk"><input type="checkbox" name="everywhere" defaultChecked={same(s)} />The same for {s.label} on every workflow{!same(s) && <span className="font-normal text-muted"> (other workflows have other people for {s.label} now)</span>}</label>
                      <div><Submit className="btn btn-sm">Save</Submit></div>
                    </form>
                  </details>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
