import Link from 'next/link'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { strategySections, strategyComments, strategyRevisions, strategyBriefs, strategyRounds, users, qaChecklists, workflowLog } from '@/db/schema'
import { seoClient } from '@/lib/seoData'
import { personName, when } from '@/lib/seo'
import { Markdown } from '@/components/Markdown'
import { ScrollSpy } from '@/components/ScrollSpy'
import { Submit } from '@/components/Buttons'
import { aiReady, strategyHash } from '@/lib/aiReview'
import { addSection, saveSection, aiBriefAction, saveAiBrief, moveSection, deleteSection, addStrategyComment, resolveStrategyComment } from '@/actions/work'
import { submitStrategyAction, newStrategyRoundAction, reviewStrategyAction, recordStrategyDecision } from '@/actions/docs'
import { requirePage, can } from '@/lib/perm'
import { strategyState } from '@/lib/docflow'
import { DocStatus, docEntries, lastSentBack } from '@/components/DocFlow'
import { History } from '@/components/History'

export default async function Strategy({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ edit?: string }> }) {
  // Strategy: View reads it; Edit writes sections, comments and the AI brief. The strategy goes through its workflow
  // (src/lib/docflow.ts): writer → QA1 → QA2 → Final QA → client → locked; sections change only while it's with the writer
  const me = await requirePage('strategy'), w = can(me, 'strategy', 'edit')
  const { slug } = await params
  const client = await seoClient(slug)
  const [live, state, rounds] = await Promise.all([
    db.select().from(strategySections).where(eq(strategySections.clientId, client.id)).orderBy(asc(strategySections.position)),
    strategyState(client.id),
    db.select({ id: strategyRounds.id }).from(strategyRounds).where(eq(strategyRounds.clientId, client.id)),
  ])
  const { round, flow, step, editable } = state, we = w && editable, edit = we ? (await searchParams).edit : undefined
  // with QA, the client, or locked: everyone reads the copy that was sent
  const sections = editable || !round ? live : round.sections.map((s) => ({ ...s, updatedAt: null, updatedBy: null }))
  const ids = sections.map((s) => s.id)
  const [log, list] = await Promise.all([
    rounds.length ? db.select().from(workflowLog).where(and(eq(workflowLog.subject, 'strategy'), inArray(workflowLog.subjectId, rounds.map((r) => r.id)))).orderBy(asc(workflowLog.id)) : [],
    step?.stepType === 'review' ? db.select().from(qaChecklists).where(and(eq(qaChecklists.kind, 'strategy'), eq(qaChecklists.stage, step.key))) : [],
  ])
  const [notes, revs, people, briefRows, hash] = await Promise.all([
    ids.length ? db.select().from(strategyComments).where(inArray(strategyComments.sectionId, ids)).orderBy(asc(strategyComments.createdAt)) : [],
    ids.length ? db.select({ id: strategyRevisions.id, sectionId: strategyRevisions.sectionId, title: strategyRevisions.title, body: strategyRevisions.body, savedAt: strategyRevisions.savedAt, savedBy: strategyRevisions.savedBy }).from(strategyRevisions).where(inArray(strategyRevisions.sectionId, ids)).orderBy(desc(strategyRevisions.id)) : [],
    db.select({ id: users.id, name: users.name, email: users.email }).from(users),
    db.select().from(strategyBriefs).where(eq(strategyBriefs.clientId, client.id)),
    strategyHash(db, client.id),
  ])
  const brief = briefRows[0]
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || 'Someone'
  const base = `/seo/clients/${slug}/strategy`
  if (!sections.length) return (
    <div className="panel py-12 text-center"><p className="mb-4 text-muted">No strategy for {client.name} yet.</p>{we && <form action={addSection.bind(null, client.id)}><Submit>Add the first section</Submit></form>}</div>
  )
  const status = round?.status ?? 'drafting', older = round && round.round > 1
  const workNote = older ? `Version ${round.round}. ${client.name} sees the approved version until this one is approved.` : 'QA reads a copy of the sections. They can’t be changed until it comes back.'
  return (
    <>
    {flow ? (
      <DocStatus me={me} flow={flow} status={status} writer={round?.submittedBy ?? null} who={who} clientName={client.name} noun="strategy"
        checklist={list[0]?.items ?? []} sentBack={lastSentBack(log.filter((r) => r.subjectId === round?.id))} canWork={w}
        submit={submitStrategyAction.bind(null, client.id)} workNote={workNote}
        review={round && step ? reviewStrategyAction.bind(null, round.id, step.key) : undefined}
        decide={round ? recordStrategyDecision.bind(null, round.id) : undefined}
        done={round && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="sm m-0"><b className="text-ink">Version {round.round} is locked</b>{round.lockedAt ? ` since ${when(round.lockedAt)}` : ''}. It’s the version in {client.name}’s portal.</p>
            {w && <form action={newStrategyRoundAction.bind(null, client.id)}><Submit className="btn" confirm={`Start version ${round.round + 1}? The sections open for changes, then go through QA and to ${client.name} again. They keep seeing version ${round.round} until then.`}>Start a new version</Submit></form>}
          </div>
        )} />
    ) : <p className="panel mb-6 sm">The strategy workflow is missing. Run the database update (pnpm db:migrate).</p>}
    <details id="ai-brief" className="panel mb-6 scroll-mt-4" open={edit === 'brief'}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-orange">AI checker <span className="text-muted">▾</span></h2>
        <span className="sm">{brief ? `Brief made ${when(brief.updatedAt)}${brief.sourceHash !== hash ? ' · out of date' : ''}` : 'No brief yet'}</span>
      </summary>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="sm max-w-[70ch]">Makes a short version of this strategy. Every deliverable is checked against it when it’s sent to QA, and the result shows in its AI notes.</p>
          {brief && <p className="sm mt-1">Brief made {when(brief.updatedAt)}{brief.updatedBy ? ` by ${who(brief.updatedBy)}` : ' automatically'}{brief.editedByHand ? ' · edited by hand' : ''}</p>}
          {brief && brief.sourceHash !== hash && <p className="note-bad mt-2">The strategy has changed since this brief was made. Press AI checker to update it.</p>}
        </div>
        {!w ? null : aiReady()
          ? <form action={aiBriefAction.bind(null, client.id)}><Submit confirm={brief?.editedByHand ? 'Make a new brief? Your edits to the current one will be replaced.' : undefined}>{brief ? 'Update AI checker' : 'AI checker'}</Submit></form>
          : <p className="sm">Add ANTHROPIC_API_KEY to .env to turn the AI checker on.</p>}
      </div>
      {brief && (edit === 'brief' ? (
        <form action={saveAiBrief.bind(null, client.id)} className="mt-4 grid gap-3">
          <label>Brief <span className="sm font-normal">Markdown. The AI checks work against exactly this text.</span><textarea name="body" rows={20} defaultValue={brief.body} className="font-mono text-[14px]" /></label>
          <div className="flex gap-2"><Submit>Save brief</Submit><Link href={`${base}#ai-brief`} className="btn">Cancel</Link></div>
        </form>
      ) : (
        <div className="mt-4 border-t border-line pt-2">
          <Markdown text={brief.body} className="article article-strategy" />
          {w && <Link href={`${base}?edit=brief#ai-brief`} className="btn btn-sm mt-3">Edit the brief</Link>}
        </div>
      ))}
    </details>
    <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <ScrollSpy /><nav className="panel strat-nav" aria-label="Sections">
        {sections.map((s) => { const open = notes.filter((n) => n.sectionId === s.id && !n.resolvedAt).length
          return <a key={s.id} href={`#s-${s.id}`} className="flex items-start justify-between gap-2"><span className={`min-w-0 ${s.clientVisible ? '' : 'text-muted'}`}>{s.title}</span>{open > 0 && <span className="pill pill-orange flex-none px-1.5 py-0">{open}</span>}</a> })}
        {we && <form action={addSection.bind(null, client.id)} className="mt-2 border-t border-line pt-2"><Submit className="btn btn-sm btn-ghost w-full">+ Add section</Submit></form>}
      </nav>
      <div className="grid min-w-0 gap-5">
        {sections.map((s, n) => {
          const mine = notes.filter((x) => x.sectionId === s.id), open = mine.filter((x) => !x.resolvedAt), closed = mine.filter((x) => x.resolvedAt), old = revs.filter((r) => r.sectionId === s.id)
          return (
            <section key={s.id} id={`s-${s.id}`} className="panel min-w-0 scroll-mt-4">
              {edit === s.id ? (
                <form action={saveSection.bind(null, s.id)} className="grid gap-4">
                  <label>Section title<input name="title" defaultValue={s.title} required maxLength={200} /></label>
                  <label>Text <span className="sm font-normal">Markdown: ## for headings, - for lists, **bold**</span><textarea name="body" rows={16} defaultValue={s.body} className="font-mono text-[14px]" /></label>
                  <label className="chk"><input type="checkbox" name="clientVisible" defaultChecked={s.clientVisible} />The client can see this section</label>
                  <div className="flex gap-2"><Submit>Save section</Submit><Link href={`${base}#s-${s.id}`} className="btn">Cancel</Link></div>
                </form>
              ) : (
                <>
                  <div className="phase-bar">
                    <h2>{s.title}</h2>
                    {we && <div className="flex flex-none gap-1">
                      {n > 0 && <form action={moveSection.bind(null, s.id, -1)}><Submit className="btn btn-sm btn-ghost">↑<span className="sr-only">Move up</span></Submit></form>}
                      {n < sections.length - 1 && <form action={moveSection.bind(null, s.id, 1)}><Submit className="btn btn-sm btn-ghost">↓<span className="sr-only">Move down</span></Submit></form>}
                      <Link href={`${base}?edit=${s.id}#s-${s.id}`} className="btn btn-sm">Edit</Link>
                    </div>}
                  </div>
                  <p className="sm mb-3">{s.clientVisible ? 'Client can see' : 'Team only'}{s.updatedAt && <> · Updated {when(s.updatedAt)}{s.updatedBy ? ` by ${who(s.updatedBy)}` : ''}</>}</p>
                  {s.body.trim() ? <Markdown text={s.body} className="article article-strategy" /> : <p className="text-muted">Nothing written yet.</p>}
                </>
              )}
              <div className="mt-5 grid gap-2 border-t border-line pt-4">
                <div className="boxh m-0">Comments{open.length ? ` (${open.length} open)` : ''}</div>
                {open.map((c) => <Comment key={c.id} c={c} clientName={client.name} canResolve={w} />)}
                {closed.length > 0 && <details><summary className="sm cursor-pointer">{closed.length} resolved</summary><div className="mt-2 grid gap-2">{closed.map((c) => <Comment key={c.id} c={c} clientName={client.name} canResolve={w} />)}</div></details>}
                {w && <form action={addStrategyComment.bind(null, s.id)} className="flex gap-2"><input name="body" placeholder="Add a comment for the team or client" aria-label="Comment" required /><Submit className="btn btn-sm flex-none">Comment</Submit></form>}
              </div>
              {old.length > 0 && edit !== s.id && (
                <details className="mt-4"><summary className="sm cursor-pointer">Earlier versions ({old.length})</summary>
                  <ul className="mt-2 grid gap-2">{old.slice(0, 10).map((r) => <li key={r.id}><details className="rounded-lg bg-[#1b1b1b] px-3 py-2"><summary className="cursor-pointer text-sm">{when(r.savedAt)}{r.savedBy ? ` · ${who(r.savedBy)}` : ''} · {r.title}</summary><Markdown text={r.body} className="article article-strategy mt-2 text-sm" /></details></li>)}</ul>
                </details>
              )}
              {we && edit !== s.id && <details className="mt-3"><summary className="sm cursor-pointer">Delete this section</summary><form action={deleteSection.bind(null, s.id)} className="mt-2"><Submit className="btn btn-sm btn-danger" confirm="Delete this section and its comments?">Delete section</Submit></form></details>}
            </section>
          )
        })}
      </div>
    </div>
    <History entries={docEntries(log, flow, client.name)} />
    </>
  )
}

function Comment({ c, clientName, canResolve }: { c: typeof strategyComments.$inferSelect; clientName: string; canResolve: boolean }) {
  return (
    <div className={`rounded-lg px-3 py-2 ${c.fromTeam ? 'bg-[#1b1b1b]' : 'bg-blue-bg'} ${c.resolvedAt ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-2 text-xs text-muted"><b className="text-ink">{c.authorName || (c.fromTeam ? 'Team' : 'Client')}</b><span className="pill px-1.5 py-0">{c.fromTeam ? 'Whissel' : clientName}</span>{when(c.createdAt)}
        {canResolve && <form action={resolveStrategyComment.bind(null, c.id, !c.resolvedAt)} className="ml-auto"><Submit className="text-xs font-semibold text-orange-soft">{c.resolvedAt ? 'Reopen' : 'Resolve'}</Submit></form>}</div>
      <p className="mt-1 text-sm whitespace-pre-line">{c.body}</p>
    </div>
  )
}
