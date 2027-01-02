import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, clients, comments, qaReviews, approvals, statusLog, qaChecklists, pageMetrics, users, itemEvents } from '@/db/schema'
import { requireAgency, can, homeFor, itemRights, canMove, hubPage, itemPage } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { queue } from '@/lib/seoData'
import { canUndo, flows, writersOf } from '@/lib/workflow'
import { flowOf, flowChoices, stepOf, follow, submitTo, ownsStep, ownerText, writerOf, workStatuses } from '@/lib/flow'
import { shortDay, longDay, shortUrl } from '@/lib/format'
import { qaHome, HUB_BASE, KIND_PATH, PLAN_OPEN, MQA, MQA_NAME, MKT_STEPS, SUBMIT_FROM, INDEX_LABEL, LIVE, hubOf, mktStep, movesFor, qaStage, statusLabel, itemName, monthLabel, typeLabel, typeOne, when, words, pageKeyOf, personName, toPeriod } from '@/lib/seo'
import { StatusPill, IndexPill, Stepper, Serp, Ext } from '@/components/seo'
import { History, type HistoryEntry } from '@/components/History'
import { MarketingView } from '@/components/MarketingView'
import { Article } from '@/components/Article'
import { articleFor, docImages } from '@/lib/article'
import { ItemImages } from '@/components/library/ItemImages'
import { itemImages } from '@/lib/libraryData'
import { ItemFiles } from '@/components/ItemFiles'
import { itemAttachments } from '@/lib/fileData'
import { ATTACHMENT_ACCEPT } from '@/lib/files'
import { VISIBLE } from '@/lib/portal'
import { STRATEGY_NOTE } from '@/lib/strategyPlan'
import { ItemFields } from '@/components/ItemFields'
import { Submit } from '@/components/Buttons'
import { aiReady, itemText, lastAiReview, reviewHash } from '@/lib/aiReview'
import { updateItem, deleteItem, addComment, addNote, aiCheckAction, moveAction, submitAction, reviewAction, marketingQaAction, recordClientDecision, undoAction, setLiveUrl } from '@/actions/work'
import { seesClient } from '@/lib/hidden'

export type ItemSP = { tab?: string; run?: string; c?: string; m?: string }

// QA sessions (?run=): the step key and the status that waits there
const RUNS: Record<string, Record<string, string>> = { seo: { qa1: 'peer_qa', qa2: 'internal_qa', final_qa: 'final_qa' }, marketing: { qa: 'internal_qa' } }

// one deliverable, SEO or marketing: the work itself, its QA step, comments and History
export async function ItemPage({ id, sp }: { id: string; sp: ItemSP }) {
  const me = await requireAgency()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [row] = await db.select({ i: contentItems, c: clients }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).where(eq(contentItems.id, id))
  if (!row || !seesClient(row.c, me.id)) notFound()
  const { i, c } = row
  // what this person may do here, from their page access (src/lib/access.ts); the actions check the same
  const rights = itemRights(me, i.kind, i.status)
  if (!rights.open) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const hub = hubOf(i.kind), base = HUB_BASE[hub], mk = hub === 'marketing'
  // its workflow (SEO) and the step it's at: who acts there, and where a pass or a send-back takes it
  const all = await flows(), flow = mk ? null : flowOf(all, i), step = flow ? stepOf(flow, i.status) : null
  const stage = mk ? (i.status === 'internal_qa' ? 'marketing' : null) : step?.stepType === 'review' && step.checklist ? step.key : null
  // its Search Console numbers once it's live (published or optimized)
  const onGoogle = !!i.liveUrl && i.kind !== 'gbp' && !mk && LIVE.includes(i.status)
  const [notes, log, qas, apps, list, metrics, people, undo, ai, imgs, atts, events] = await Promise.all([
    db.select().from(comments).where(eq(comments.itemId, id)).orderBy(asc(comments.createdAt)),
    db.select().from(statusLog).where(eq(statusLog.itemId, id)).orderBy(asc(statusLog.id)),
    db.select().from(qaReviews).where(eq(qaReviews.itemId, id)).orderBy(asc(qaReviews.createdAt)),
    db.select().from(approvals).where(eq(approvals.itemId, id)).orderBy(asc(approvals.createdAt)),
    stage ? db.select().from(qaChecklists).where(and(eq(qaChecklists.kind, i.kind), eq(qaChecklists.stage, stage))) : Promise.resolve([]),
    onGoogle ? db.select().from(pageMetrics).where(and(eq(pageMetrics.clientId, c.id), eq(pageMetrics.pageKey, pageKeyOf(i.liveUrl)))) : Promise.resolve([]),
    db.select({ id: users.id, name: users.name, email: users.email, agencyRole: users.agencyRole }).from(users),
    canUndo(me, i),
    mk ? Promise.resolve(null) : lastAiReview(db, id),
    itemImages(id, c.id),
    itemAttachments(id),
    db.select().from(itemEvents).where(eq(itemEvents.itemId, id)).orderBy(asc(itemEvents.createdAt)),
  ])
  const who = (uid: string | null) => personName(people.find((p) => p.id === uid)) || 'Someone'
  const skipClient = mk ? c.marketingClientApproval === false : c.seoClientApproval === false, checklist = list[0]?.items ?? []
  const editing = sp.tab === 'edit' && rights.edit, here = `${base}/items/${id}`
  const lastQa = qas.at(-1), lastApp = apps.at(-1), writer = writerOf(log, workStatuses(all))
  const stageName = (k: string) => (k === 'marketing' ? MQA : qaStage(k)?.[1] ?? k)
  // the article (the editor's copy, or the Markdown read the same way) and image warnings, on the Images panel and with
  // the QA checklist (videos don't need a photo; images in the article count too)
  const article = ['ad', 'video', 'graphic', 'gbp'].includes(i.kind) ? null : articleFor(i), inArticle = docImages(article)
  const n = (k: number) => `${k} image${k === 1 ? '' : 's'}`, missingAlt = imgs.filter((x) => !x.alt).length, articleNoAlt = inArticle.filter((x) => !x.alt.trim()).length
  const imgWarn = [i.kind !== 'video' && !imgs.length && !inArticle.length && 'No image yet', missingAlt && `${n(missingAlt)} missing alt text`, articleNoAlt && `${n(articleNoAlt)} in the article missing alt text`].filter(Boolean) as string[]
  const imgNote = imgWarn.length ? <p className="note-warn m-0">{imgWarn.join(' · ')} (see <a href="#images">Images</a>)</p> : null
  const run = sp.run && RUNS[hub][sp.run] ? sp.run : null
  const runFields = run ? <><input type="hidden" name="run" value={run} /><input type="hidden" name="c" value={sp.c ?? ''} /><input type="hidden" name="m" value={sp.m ?? ''} /></> : null

  // a QA session: where this item sits among the ones waiting at this step that this person can check
  let runBar = null
  if (run) {
    const m = toPeriod(sp.m)
    let q = (await queue([RUNS[hub][run]], hub)).filter((r) => (!sp.c || r.clientSlug === sp.c) && (!m || r.period === m))
    if (!mk) { const ws = await writersOf(q.map((r) => r.id), all); q = q.filter((r) => { const f = flowOf(all, r), st = f && stepOf(f, r.status); return !!st && ownsStep(me, st, ws.get(r.id) ?? null) }) }
    const at = q.findIndex((r) => r.id === id), next = q[at + 1] ?? (at > 0 ? q[0] : null)
    const keep = `run=${run}&c=${encodeURIComponent(sp.c ?? '')}&m=${encodeURIComponent(sp.m ?? '')}`
    if (at >= 0) runBar = (
      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 border-orange py-3">
        <div><b>{mk ? MQA : stageName(run)} session</b> <span className="sm">· {at + 1} of {q.length} waiting for you</span></div>
        <div className="flex gap-2">{next && next.id !== id && <Link href={`${base}/items/${next.id}?${keep}`} className="btn btn-sm">Skip for now →</Link>}<Link href={qaHome(base, run, sp.c, sp.m)} className="btn btn-sm btn-ghost">Exit</Link></div>
      </div>
    )
  }

  const action = (() => {
    if (mk && i.status === 'internal_qa' && !(me.marketingReviewer && rights.signoff)) return <ActionBox title={`Waiting for ${MQA_NAME}`} quiet><p className="sm">{skipClient ? `${MQA_NAME}’s approval is final for this client.` : `It goes to the client once ${MQA_NAME} passes it.`}</p></ActionBox>
    if (mk && i.status === 'internal_qa') return (
      <ActionBox title={MQA}>
        <form action={marketingQaAction.bind(null, id)} className="grid gap-3">
          {runFields}
          {imgNote}
          <div className="grid gap-2">{checklist.map((x, n) => <label key={n} className="chk"><input type="checkbox" name="tick" value={n} />{x}</label>)}</div>
          <label>Notes<textarea name="comment" rows={3} placeholder="Required if you send it back" /></label>
          <div className="flex flex-wrap gap-2"><Submit name="decision" value="pass">{skipClient ? 'Approve' : 'Pass and send to client'}</Submit><Submit name="decision" value="fail" className="btn btn-danger">Send back</Submit></div>
          {skipClient && <p className="sm">{c.name} doesn’t approve marketing deliverables, so your approval is final.</p>}
        </form>
      </ActionBox>
    )
    // QA1, QA2 and Final QA: the step's owners pass it on or send it back (the workflow says where each goes)
    if (flow && step?.stepType === 'review') {
      const pass = follow(flow, step, 'pass', skipClient), then = pass ? (pass.step.stepType === 'client' ? 'the client' : pass.step.stepType === 'review' ? pass.step.label : 'approved') : null
      if (!(rights.signoff && ownsStep(me, step, writer))) {
        const why = me.id === writer && step.owner.rule === 'signoff_not_author' ? `You sent it to QA, so someone else does ${step.label}.`
          : `${ownerText(step, who, writer)} ${step.owner.rule === 'users' && step.owner.users?.length === 1 ? 'does' : 'can do'} this check.`
        return <ActionBox title={`Waiting for ${step.label}`} quiet><p className="sm">{why}{then && ` Then it goes to ${then}.`}{pass?.skipped && ` ${c.name} doesn’t approve SEO work.`}</p></ActionBox>
      }
      return (
        <ActionBox title={step.label}>
          <form action={reviewAction.bind(null, id, step.key)} className="grid gap-3">
            {runFields}
            {imgNote}
            {checklist.length > 0 && <div className="grid gap-2">{checklist.map((x, n) => <label key={n} className="chk"><input type="checkbox" name="tick" value={n} />{x}</label>)}</div>}
            {step.checklist && !checklist.length && <p className="sm">No checklist for this type yet. A super admin can add one on Workflows.</p>}
            <label>Notes for the writer<textarea name="comment" rows={3} placeholder="Required if you send it back" /></label>
            <div className="flex flex-wrap gap-2">
              <Submit name="decision" value="pass">{!pass ? 'Pass' : pass.skipped || pass.step.stepType === 'ship' ? 'Approve' : pass.step.stepType === 'client' ? 'Approve and send to the client' : `Pass to ${pass.step.label}`}</Submit>
              <Submit name="decision" value="fail" className="btn btn-danger">Send back to the writer</Submit>
            </div>
            {pass?.skipped && <p className="sm">{c.name} doesn’t approve SEO work, so this approval is final.</p>}
          </form>
        </ActionBox>
      )
    }
    if (i.status === 'client_review') return (
      <ActionBox title={`With ${c.name}`} quiet>
        {!rights.client ? <p className="sm">The client approves this in their portal.</p> : <>
        <p className="sm mb-2">The client approves this in their portal. If they replied another way, record it here.</p>
        <form action={recordClientDecision.bind(null, id)} className="grid gap-2">
          <textarea name="comment" rows={2} placeholder="e.g. Approved by Sam over email, Dec 4" aria-label="What the client said" />
          <div className="flex flex-wrap gap-2"><Submit name="decision" value="approved" className="btn btn-sm">Record approval</Submit><Submit name="decision" value="changes_requested" className="btn btn-sm">Record change request</Submit></div>
        </form></>}
      </ActionBox>
    )
    // sending it on from writing: where the workflow says (QA1, or back to the client after their changes); Diego for marketing
    const target = !SUBMIT_FROM.includes(i.status) || !rights.edit ? null : mk ? { label: MQA, client: false } : (() => {
      const t = flow && submitTo(flow, i.status, skipClient)
      return t ? { label: t.step.stepType === 'client' ? 'the client' : t.step.label, client: t.step.stepType === 'client' } : null
    })()
    const submit = target && (target.client ? 'Revised: send to the client' : i.status === 'qa_failed' ? `Fixed: send to ${target.label}` : i.status === 'changes_requested' ? `Revised: send to ${target.label}` : `Send to ${target.label}`)
    const moves = movesFor(i.status, i.kind).filter(([to]) => canMove(rights, to))
    // new pages and GBP posts need a photo before QA (src/lib/workflow.ts submitItem); refreshes and marketing don't
    const needsPhoto = !!submit && !mk && flow?.key !== 'refresh' && !imgs.length && !inArticle.length
    if (!moves.length && !submit) return null
    return (
      <ActionBox title="Next step" quiet={!['qa_failed', 'changes_requested'].includes(i.status)}>
        {i.status === 'qa_failed' && <p className="note-bad mb-3"><b>Fixes needed: sent back at {lastQa ? stageName(lastQa.stage) : 'QA'}{lastQa?.reviewerId ? ` by ${who(lastQa.reviewerId)}` : ''}{lastQa?.comment ? ':' : '.'}</b> {lastQa?.comment}</p>}
        {i.status === 'changes_requested' && <p className="note-bad mb-3"><b>Fixes needed: the client asked for changes{lastApp?.comment ? ':' : '.'}</b> {lastApp?.comment}</p>}
        {needsPhoto && <p className="note-warn mb-3">Add a photo before it goes to QA: pick one from the client’s library under <a href="#images">Images</a>.</p>}
        <div className="flex flex-wrap gap-2">
          {submit && (needsPhoto ? <button className="btn btn-sm btn-primary" disabled>{submit}</button> : <form action={submitAction.bind(null, id)}><Submit className="btn btn-sm btn-primary">{submit}</Submit></form>)}
          {moves.map(([to, label], n) => <form key={to} action={moveAction.bind(null, id, to)}><Submit className={`btn btn-sm ${n === 0 && !submit ? 'btn-primary' : ''}`}>{label}</Submit></form>)}
        </div>
        {['approved', 'scheduled'].includes(i.status) && !i.liveUrl && i.kind !== 'gbp' && !mk && rights.publish && (
          <form action={setLiveUrl.bind(null, id)} className="mt-3 grid gap-2">
            <label className="text-sm">Live URL <span className="sm font-normal">saving it marks it published</span><input name="liveUrl" type="url" required maxLength={2000} placeholder="https://" /></label>
            <Submit className="btn btn-sm w-fit">Save live URL and mark published</Submit>
          </form>
        )}
      </ActionBox>
    )
  })()

  const history = historyOf({ i, events, log, qas, apps, who, team: (uid) => !!people.find((p) => p.id === uid)?.agencyRole, stageName })
  const P = metrics[0]
  // the progress line: the workflow's steps (the client's skipped when they don't approve this work); marketing's own
  const line = mk ? { steps: MKT_STEPS.filter(([k]) => !(skipClient && k === 'client')), current: mktStep(i.status) }
    : { steps: (flow?.steps ?? []).filter((s) => !(s.optional && skipClient)).map((s) => [s.key, s.label] as const), current: step?.key }

  return (
    <>
      {runBar}
      <div className="crumbs">{can(me, hubPage(hub, 'clients')) ? <Link href={`${base}/clients/${c.slug}`} className="no-underline">{c.name}</Link> : c.name} / {can(me, hubPage(hub, itemPage(i.kind))) ? <Link href={`${base}/clients/${c.slug}/${KIND_PATH[i.kind]}`} className="no-underline">{typeLabel(c, i.kind)}</Link> : typeLabel(c, i.kind)} / {monthLabel(i.period)}</div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="m-0 text-[clamp(32px,3.6vw,46px)]">{itemName(i)}</h1>
        <div className="flex items-center gap-2">{undo && <form action={undoAction.bind(null, id)}><Submit className="btn btn-sm">↶ Undo</Submit></form>}<StatusPill status={i.status} kind={i.kind} />{i.kind !== 'gbp' && !mk && i.indexStatus !== 'unknown' && <IndexPill status={i.indexStatus} />}</div>
      </div>
      {line.steps.length > 0 && <Stepper steps={line.steps} current={line.current} back={['qa_failed', 'changes_requested'].includes(i.status)} />}
      {flow && <p className="sm -mt-3 mb-4">{flow.name} workflow{flow.version > 1 ? `, version ${flow.version}` : ''}{!step && ` · “${statusLabel(i.status)}” isn’t one of its steps`}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4">
          {editing ? (
            <form action={updateItem.bind(null, id)} className="panel grid gap-4">
              <ItemFields kind={i.kind} i={i} clientId={c.id} doc={article} workflows={PLAN_OPEN.includes(i.status) ? flowChoices(all, i.kind).map((f) => ({ key: f.key, name: f.name })) : undefined} workflow={flow?.key} />
              <div className="flex flex-wrap gap-2"><Submit>Save changes</Submit><Link href={here} className="btn">Cancel</Link></div>
            </form>
          ) : (
            <article className="panel relative p-7">
              {rights.edit && <Link href={`${here}?tab=edit`} className="btn btn-sm absolute top-4 right-4">Edit details</Link>}
              {['ad', 'video', 'graphic'].includes(i.kind) ? <MarketingView i={i} client={c} /> : i.kind === 'gbp' ? (
                <>
                  <p className="sm">GMB post · {i.category || 'Update'} · Button: <b className="text-ink">{i.cta || '—'}</b>{i.publishDate && <> · Goes out {shortDay(i.publishDate)}</>}</p>
                  <p className="mt-4 text-[17px] leading-relaxed whitespace-pre-line">{i.body || 'No copy yet.'}</p>
                  {i.linkedUrl && <p className="sm mt-4">Links to <Ext url={i.linkedUrl} /></p>}
                </>
              ) : (
                <>
                  <div className="pr-28 font-sans text-[28px] leading-tight font-bold">{i.title || i.keyword || 'Untitled'}</div>
                  <p className="sm mt-2 mb-6">{[i.keyword && (i.kind === 'landing' ? `Campaign: ${i.keyword}` : `Target search: “${i.keyword}”`), i.content && `${words(i.content).toLocaleString()} words`, i.publishDate && `Goes live ${shortDay(i.publishDate)}`].filter(Boolean).join(' · ')}</p>
                  {i.kind === 'landing' && i.docUrl && <p className="mb-4"><Ext url={i.docUrl} text="Open the design or copy doc ↗" /></p>}
                  {i.body && <div className="mb-6 rounded-lg bg-[#1b1b1b] px-4 py-3 text-sm"><div className="boxh mb-1">Brief</div><p className="whitespace-pre-line">{i.body}</p></div>}
                  {article ? <Article doc={article} h1={i.h1} /> : <p className="text-muted">No article text yet.</p>}
                </>
              )}
            </article>
          )}
          {!editing && <ItemImages itemId={id} clientId={c.id} images={imgs} inArticle={inArticle.length} readOnly={!(rights.edit || can(me, hubPage(hub, 'images'), 'edit'))} canUpload={can(me, hubPage(hub, 'images'), 'edit')} />}
          {!editing && <ItemFiles itemId={id} files={atts} accept={ATTACHMENT_ACCEPT} clientSees={VISIBLE.includes(i.status)} readOnly={!rights.edit} />}
          {!editing && (!mk || i.kind === 'landing') && (i.metaTitle || i.metaDescription) && <section><div className="boxh">How it could look on Google</div><Serp site={c.website} slug={i.urlSlug} title={i.metaTitle} desc={i.metaDescription} /></section>}
          {!editing && rights.edit && PLAN_OPEN.includes(i.status) && (
            <details className="text-sm"><summary className="sm cursor-pointer">Delete this {typeOne(c, i.kind)}</summary>
              <form action={deleteItem.bind(null, id)} className="mt-2"><Submit className="btn btn-sm btn-danger" confirm="Delete it? This can’t be undone.">Delete</Submit></form></details>
          )}
        </div>
        <aside className="item-side">
          {action}
          {onGoogle && (
            <section className="sidebox"><h2>On Google{P?.periodStart && <span className="ml-1 normal-case tracking-normal"> · {shortDay(P.periodStart)} to {shortDay(P.periodEnd)}</span>}</h2>
              {P ? <div className="grid grid-cols-3 gap-2 text-center">{[['Clicks', P.clicks.toLocaleString('en-CA')], ['Times shown', P.impressions.toLocaleString('en-CA')], ['Avg position', P.position == null ? '—' : P.position.toFixed(1)]].map(([l, v]) => <div key={l} className="rounded-lg bg-[#1b1b1b] py-2"><b className="font-display text-2xl font-normal">{v}</b><div className="text-[11px] text-muted">{l}</div></div>)}</div>
                : <p className="sm">No Search Console numbers for this page yet.</p>}
              <p className="mt-2 text-xs"><Ext url={i.liveUrl!} text="Open the live page ↗" /></p>
            </section>
          )}
          {!mk && (
            <section className="sidebox">
              <h2>AI notes</h2>
              {ai ? (
                <>
                  {ai.verdict === 'verified'
                    ? <p className="m-0 font-bold text-green">✓ Verified</p>
                    : <ul className="m-0 grid gap-2 p-0">{ai.notes.map((n, k) => <li key={k} className="list-none rounded-lg bg-[#1b1b1b] px-3 py-2 text-sm"><span className={`pill mr-1.5 ${n.level === 'fix' ? 'pill-red' : 'pill-orange'}`}>{n.level === 'fix' ? 'Fix' : 'Check'}</span>{n.note}</li>)}</ul>}
                  <p className="mt-2 text-xs text-muted">Checked against the strategy {when(ai.createdAt)}{ai.requestedBy ? ` by ${who(ai.requestedBy)}` : ', automatically when it went to QA'}{ai.contentHash !== reviewHash(i) ? ' · it has changed since' : ''}</p>
                </>
              ) : <p className="sm">{itemText(i) ? 'Not checked yet.' : 'Nothing to check until there’s text.'}</p>}
              {itemText(i) && (rights.edit || rights.signoff) && (aiReady()
                ? <form action={aiCheckAction.bind(null, id)} className="mt-2"><Submit className="btn btn-sm">{ai ? 'Check again' : 'Check with AI'}</Submit></form>
                : <p className="mt-2 text-xs text-muted">Add ANTHROPIC_API_KEY to .env to turn the AI check on.</p>)}
            </section>
          )}
          <section className="sidebox">
            <h2>Comments{notes.length ? ` (${notes.length})` : ''}</h2>
            <div className="grid gap-2.5">
              {notes.map((n) => <div key={n.id} className={`rounded-lg px-3 py-2 ${n.internal ? 'bg-[#1b1b1b]' : 'bg-blue-bg'}`}><div className="text-xs text-muted"><b className="text-ink">{n.author || 'Someone'}</b> · {when(n.createdAt)} · {n.internal ? 'team only' : 'client can see'}</div><p className="mt-1 text-sm whitespace-pre-line">{n.body}</p></div>)}
              {!notes.length && <p className="sm">No comments yet.</p>}
            </div>
            {rights.comment && <form action={addComment.bind(null, id)} className="mt-3 grid gap-2">
              <textarea name="body" rows={2} placeholder="Add a comment" aria-label="Comment" required />
              <div className="flex items-center justify-between gap-2"><label className="chk"><input type="checkbox" name="internal" defaultChecked />Team only</label><Submit className="btn btn-sm">Comment</Submit></div>
            </form>}
          </section>
        </aside>
      </div>
      <History entries={history} note={rights.comment ? addNote.bind(null, id) : undefined} />
    </>
  )
}

type Ev = typeof itemEvents.$inferSelect
type Log = typeof statusLog.$inferSelect
type Qa = typeof qaReviews.$inferSelect
type App = typeof approvals.$inferSelect
const lower = (l: string) => (/^[A-Z]{2}/.test(l) ? l : l[0].toLowerCase() + l.slice(1))
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const REVIEWED = ['qa1', 'qa2', 'final_qa', 'marketing', 'review']

// the History: its own events, status moves, QA decisions and client decisions, as one list
function historyOf({ i, events, log, qas, apps, who, team, stageName }: {
  i: typeof contentItems.$inferSelect; events: Ev[]; log: Log[]; qas: Qa[]; apps: App[]
  who: (uid: string | null) => string; team: (uid: string | null) => boolean; stageName: (k: string) => string
}): HistoryEntry[] {
  const label = (s: string) => statusLabel(s, i.kind)
  const by = (e: { byUser: string | null; byName?: string | null }) => (e.byUser ? who(e.byUser) : e.byName ?? null)
  // done through the connector (src/lib/connector.ts): "Alex, using Claude"
  const using = (name: string | null, app: string | null | undefined) => (app ? `${name ?? 'Someone'}, using ${app}` : name)
  const out: HistoryEntry[] = events.map((e) => {
    const f = e.fields ?? []
    const fromStrategy = e.type === 'created' && !!e.note?.startsWith(STRATEGY_NOTE)
    const text = e.type === 'created' ? (e.byName ? `Imported from ${e.byName}` : e.note === 'Monthly plan' ? 'Added in the monthly plan' : e.note === 'Plan' ? 'Added in the plan'
      : e.note === 'From the strategy' ? 'Added from the strategy' : fromStrategy ? `Added from the approved strategy${e.note!.endsWith(', version 1') ? '' : e.note!.slice(STRATEGY_NOTE.length)}` : e.note ? `Added, on ${e.note}` : 'Added')
      : e.type === 'edited' && f.length === 1 && f[0] === 'Publish date' && e.note ? (e.note === 'removed' ? 'Removed the publish date' : `Set the publish date to ${longDay(e.note)}`)
      : e.type === 'edited' && f.length === 1 && f[0] === 'Month' && e.note?.startsWith('Moved to ') ? `Moved to ${monthLabel(`${e.note.slice(9)}-01`)}`
      : e.type === 'edited' && f.length === 1 && f[0] === 'Indexing' && e.note ? `Indexing set to ${(INDEX_LABEL[e.note] ?? e.note).toLowerCase()}`
      : e.type === 'edited' ? `Changed ${listOf(f.map(lower))}`
      : e.type === 'note' ? 'Note'
      : e.type === 'image_added' ? `Added an image${e.note ? `: ${e.note}` : ''}`
      : e.type === 'image_removed' ? `Removed an image${e.note ? `: ${e.note}` : ''}`
      : e.type === 'file_added' ? `Attached ${e.note ?? 'a file'}`
      : e.type === 'file_removed' ? `Removed the attachment ${e.note ?? ''}`.trim()
      : e.type === 'live_url' ? `Live URL set to ${shortUrl(e.note)}`
      : e.type === 'workflow' ? `Moved to the ${e.note} workflow`
      : e.type === 'ai_approved' ? (e.note === 'Write anyway' ? 'Chose Write anyway after Claude flagged it' : e.note === 'Retry' ? 'Sent back to be written again' : 'Approved for writing')
      : e.type === 'ai_flagged' ? 'Claude stopped and handed it back'
      : e.type === 'ai_failed' ? 'Claude couldn’t write it' : e.type
    const detail = ['note', 'ai_flagged', 'ai_failed'].includes(e.type) ? e.note : null
    return { at: e.createdAt, text, who: fromStrategy ? 'The hub' : using(by(e), e.via), detail, tone: e.type === 'note' ? 'note' : e.type === 'ai_flagged' || e.type === 'ai_failed' ? 'bad' : null }
  })
  for (const e of log) {
    // a QA or client decision shows as its review below; one that was taken back shows here, struck out
    if (REVIEWED.includes(e.via ?? '') && !e.undone) continue
    const from = e.fromStatus, to = e.toStatus
    const text = e.via === 'sheets' ? `Status set to ${label(to)}`
      : ['published', 'scheduled', 'optimized'].includes(to) ? `Marked ${label(to).toLowerCase()}`
      : from && ['planned', 'ready', 'drafting', 'needs_image', 'qa_failed', 'changes_requested'].includes(from) && ['peer_qa', 'internal_qa', 'final_qa'].includes(to) ? `Sent to ${label(to)}`
      : to === 'ready' ? 'Moved to Ready to write'
      : to === 'drafting' && from && ['planned', 'ready'].includes(from) ? 'Writing started'
      : to === 'planned' && from === 'ready' ? (e.via?.startsWith('app:') ? 'Handed back to planning (flagged)' : 'Taken back to planning')
      : from === 'changes_requested' && to === 'client_review' ? 'Sent the revision to the client'
      : `Moved from ${from ? label(from) : 'nothing'} to ${label(to)}`
    out.push({ at: e.createdAt, text, who: e.via === 'sheets' ? 'Google Sheets' : e.via === 'nightly' ? 'The hub, on its publish date' : e.via === 'tidy' ? 'The hub’s tidy-up' : e.byUser ? using(who(e.byUser), e.via?.startsWith('app:') ? e.via.slice(4) : null) : null, undone: e.undone })
  }
  for (const q of qas) {
    const ticks = Object.keys(q.checklist ?? {}).length
    out.push({ at: q.createdAt, text: `${stageName(q.stage)} ${q.passed ? 'passed' : 'sent it back'}${q.passed && ticks ? ` (${ticks} checks)` : ''}`, who: q.reviewerId ? who(q.reviewerId) : null, detail: q.comment, tone: q.passed ? 'good' : 'bad' })
  }
  for (const a of apps) {
    const ok = a.decision === 'approved', mine = a.userId && team(a.userId)
    out.push({ at: a.createdAt, text: mine ? `Recorded the client’s ${ok ? 'approval' : 'change request'}` : ok ? 'Client approved' : 'Client asked for changes', who: a.userId ? who(a.userId) : 'Client', detail: a.comment, tone: ok ? 'good' : 'bad' })
  }
  // older deliverables have no "added" event: their creation time stands in
  if (!events.some((e) => e.type === 'created')) out.push({ at: i.createdAt, text: i.importKey ? 'Imported from Google Sheets' : 'Added', who: i.createdBy ? who(i.createdBy) : null })
  return out
}

function ActionBox({ title, quiet, children }: { title: string; quiet?: boolean; children: React.ReactNode }) {
  return <section className={`sidebox ${quiet ? '' : 'border-orange'}`}><h2 className={quiet ? '' : 'text-orange-soft'}>{title}</h2>{children}</section>
}
