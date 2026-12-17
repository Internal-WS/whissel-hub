import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, clients, comments, qaReviews, approvals, statusLog, qaChecklists, tasks, pageMetrics, users } from '@/db/schema'
import { requireAgency, isSuperAdmin, can, homeFor, itemRights, canMove, hubPage, itemPage } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { queue } from '@/lib/seoData'
import { canUndo } from '@/lib/workflow'
import { shortDay } from '@/lib/format'
import { HUB_BASE, KIND_PATH, PLAN_OPEN, QA1, QA2, QA1_NAME, QA2_NAME, MQA, MQA_NAME, hubOf, movesFor, statusLabel, itemName, monthLabel, typeLabel, typeOne, when, words, pageKeyOf, personName, toPeriod } from '@/lib/seo'
import { StatusPill, IndexPill, Stepper, Serp, Ext } from '@/components/seo'
import { MarketingView } from '@/components/MarketingView'
import { Article } from '@/components/Article'
import { articleFor, docImages } from '@/lib/article'
import { ItemImages } from '@/components/library/ItemImages'
import { itemImages } from '@/lib/libraryData'
import { ItemFiles } from '@/components/ItemFiles'
import { itemAttachments } from '@/lib/fileData'
import { ATTACHMENT_ACCEPT } from '@/lib/files'
import { VISIBLE } from '@/lib/portal'
import { ItemFields } from '@/components/ItemFields'
import { Submit } from '@/components/Buttons'
import { aiReady, itemText, lastAiReview, reviewHash } from '@/lib/aiReview'
import { updateItem, deleteItem, addComment, aiCheckAction, moveAction, qaAction, finalAction, marketingQaAction, recordClientDecision, undoAction, setLiveUrl } from '@/actions/work'

export type ItemSP = { tab?: string; run?: string; c?: string; m?: string }

// one deliverable, SEO or marketing: the work itself, its QA step, comments, tasks and history
export async function ItemPage({ id, sp }: { id: string; sp: ItemSP }) {
  const me = await requireAgency()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [row] = await db.select({ i: contentItems, c: clients }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId)).where(eq(contentItems.id, id))
  if (!row) notFound()
  const { i, c } = row
  // what this person may do here, from their page access (src/lib/access.ts); the actions check the same
  const rights = itemRights(me, i.kind, i.status)
  if (!rights.open) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  const hub = hubOf(i.kind), base = HUB_BASE[hub], mk = hub === 'marketing'
  const [notes, log, qas, apps, list, itemTasks, metrics, people, undo, ai, imgs, atts] = await Promise.all([
    db.select().from(comments).where(eq(comments.itemId, id)).orderBy(asc(comments.createdAt)),
    db.select().from(statusLog).where(eq(statusLog.itemId, id)).orderBy(asc(statusLog.id)),
    db.select().from(qaReviews).where(eq(qaReviews.itemId, id)).orderBy(asc(qaReviews.createdAt)),
    db.select().from(approvals).where(eq(approvals.itemId, id)).orderBy(asc(approvals.createdAt)),
    db.select().from(qaChecklists).where(eq(qaChecklists.kind, i.kind)),
    isSuperAdmin(me) ? db.select().from(tasks).where(eq(tasks.itemId, id)).orderBy(asc(tasks.createdAt)) : Promise.resolve([]),
    i.liveUrl ? db.select().from(pageMetrics).where(and(eq(pageMetrics.clientId, c.id), eq(pageMetrics.pageKey, pageKeyOf(i.liveUrl)))) : Promise.resolve([]),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users),
    canUndo(me, i),
    mk ? Promise.resolve(null) : lastAiReview(db, id),
    itemImages(id, c.id),
    itemAttachments(id),
  ])
  const who = (uid: string | null) => personName(people.find((p) => p.id === uid)) || 'Someone'
  const skipClient = mk ? c.marketingClientApproval === false : c.seoClientApproval === false, checklist = list[0]?.items ?? []
  const editing = sp.tab === 'edit' && rights.edit, here = `${base}/items/${id}`
  const lastQa = qas.at(-1), lastApp = apps.at(-1)
  // the article (the editor's copy, or the Markdown read the same way) and image warnings, on the Images panel and with
  // the QA checklist (videos don't need a photo; images in the article count too)
  const article = ['ad', 'video', 'graphic', 'gbp'].includes(i.kind) ? null : articleFor(i), inArticle = docImages(article)
  const n = (k: number) => `${k} image${k === 1 ? '' : 's'}`, missingAlt = imgs.filter((x) => !x.alt).length, articleNoAlt = inArticle.filter((x) => !x.alt.trim()).length
  const imgWarn = [i.kind !== 'video' && !imgs.length && !inArticle.length && 'No image yet', missingAlt && `${n(missingAlt)} missing alt text`, articleNoAlt && `${n(articleNoAlt)} in the article missing alt text`].filter(Boolean) as string[]
  const imgNote = imgWarn.length ? <p className="note-warn m-0">{imgWarn.join(' · ')} (see <a href="#images">Images</a>)</p> : null
  const run = sp.run === 'qa' || (sp.run === 'final' && !mk) ? sp.run : null
  const runFields = run ? <><input type="hidden" name="run" value={run} /><input type="hidden" name="c" value={sp.c ?? ''} /><input type="hidden" name="m" value={sp.m ?? ''} /></> : null

  // a QA session: where this item sits in the queue
  let runBar = null
  if (run) {
    const m = toPeriod(sp.m)
    const q = (await queue([run === 'qa' ? 'internal_qa' : 'final_qa'], hub)).filter((r) => (!sp.c || r.clientSlug === sp.c) && (!m || r.period === m))
    const at = q.findIndex((r) => r.id === id), next = q[at + 1] ?? (at > 0 ? q[0] : null)
    const keep = `run=${run}&c=${encodeURIComponent(sp.c ?? '')}&m=${encodeURIComponent(sp.m ?? '')}`
    if (at >= 0) runBar = (
      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 border-orange py-3">
        <div><b>{mk ? MQA : run === 'qa' ? QA1 : QA2} session</b> <span className="sm">· {at + 1} of {q.length} waiting</span></div>
        <div className="flex gap-2">{next && next.id !== id && <Link href={`${base}/items/${next.id}?${keep}`} className="btn btn-sm">Skip for now →</Link>}<Link href={`${base}/qa?stage=${run}${sp.c ? `&c=${sp.c}` : ''}${sp.m ? `&m=${sp.m}` : ''}`} className="btn btn-sm btn-ghost">Exit</Link></div>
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
    if (i.status === 'internal_qa' && !(me.firstReviewer && rights.signoff)) return <ActionBox title={`Waiting for ${QA1_NAME}`} quiet><p className="sm">It moves to {QA2_NAME} once {QA1_NAME} passes it.</p></ActionBox>
    if (i.status === 'internal_qa') return (
      <ActionBox title={QA1}>
        <form action={qaAction.bind(null, id)} className="grid gap-3">
          {runFields}
          {imgNote}
          <div className="grid gap-2">{checklist.map((x, n) => <label key={n} className="chk"><input type="checkbox" name="tick" value={n} />{x}</label>)}</div>
          <label>Notes for the writer<textarea name="comment" rows={3} placeholder="Required if you send it back" /></label>
          <div className="flex flex-wrap gap-2"><Submit name="decision" value="pass">Pass to {QA2_NAME}</Submit><Submit name="decision" value="fail" className="btn btn-danger">Send back to writer</Submit></div>
        </form>
      </ActionBox>
    )
    if (i.status === 'final_qa' && !(me.finalReviewer && rights.signoff)) return <ActionBox title={`Waiting for ${QA2_NAME}`} quiet><p className="sm">Passed {QA1_NAME}. {skipClient ? `${QA2_NAME}’s approval is final: this client doesn’t approve SEO work.` : `It goes to the client once ${QA2_NAME} approves it.`}</p></ActionBox>
    if (i.status === 'final_qa') return (
      <ActionBox title={QA2}>
        <form action={finalAction.bind(null, id)} className="grid gap-3">
          {runFields}
          {imgNote}
          <label>Notes<textarea name="comment" rows={3} placeholder="Required if you send it back" /></label>
          <div className="flex flex-wrap gap-2"><Submit name="decision" value="pass">{skipClient ? 'Approve' : 'Approve and send to client'}</Submit><Submit name="decision" value="fail" className="btn btn-danger">Send back to writer</Submit></div>
          {skipClient && <p className="sm">{c.name} doesn’t approve SEO work, so your approval is final.</p>}
        </form>
      </ActionBox>
    )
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
    const moves = movesFor(i.status, i.kind).filter(([to]) => canMove(rights, to))
    if (!moves.length) return null
    return (
      <ActionBox title="Next step" quiet={!['qa_failed', 'changes_requested'].includes(i.status)}>
        {i.status === 'qa_failed' && lastQa?.comment && <p className="note-bad mb-3"><b>{lastQa.stage === 'final' ? QA2 : lastQa.stage === 'marketing' ? MQA : QA1}:</b> {lastQa.comment}</p>}
        {i.status === 'changes_requested' && lastApp?.comment && <p className="note-bad mb-3"><b>Client:</b> {lastApp.comment}</p>}
        <div className="flex flex-wrap gap-2">{moves.map(([to, label], n) => <form key={to} action={moveAction.bind(null, id, to)}><Submit className={`btn btn-sm ${n === 0 ? 'btn-primary' : ''}`}>{label}</Submit></form>)}</div>
        {['approved', 'scheduled'].includes(i.status) && !i.liveUrl && i.kind !== 'gbp' && !mk && rights.publish && (
          <form action={setLiveUrl.bind(null, id)} className="mt-3 grid gap-2">
            <label className="text-sm">Live URL <span className="sm font-normal">needed before it’s marked published</span><input name="liveUrl" type="url" required maxLength={2000} placeholder="https://" /></label>
            <Submit className="btn btn-sm w-fit">Save live URL</Submit>
          </form>
        )}
      </ActionBox>
    )
  })()

  const history = [
    ...log.map((e) => ({ at: e.createdAt, text: `${e.fromStatus ? statusLabel(e.fromStatus, i.kind) + ' → ' : ''}${statusLabel(e.toStatus, i.kind)}${e.byUser ? ` · ${who(e.byUser)}` : ''}${e.undone ? ' (undone)' : ''}` })),
    ...qas.map((x) => ({ at: x.createdAt, text: `${x.stage === 'final' ? QA2 : x.stage === 'marketing' ? MQA : QA1} ${x.passed ? 'passed' : 'sent back'}${x.comment ? `: ${x.comment}` : ''}` })),
    ...apps.map((a) => ({ at: a.createdAt, text: `Client ${a.decision === 'approved' ? 'approved' : 'asked for changes'}${a.comment ? `: ${a.comment}` : ''}` })),
    { at: i.createdAt, text: 'Added' },
  ].sort((a, b) => b.at.getTime() - a.at.getTime())
  const P = metrics[0]

  return (
    <>
      {runBar}
      <div className="crumbs">{can(me, hubPage(hub, 'clients')) ? <Link href={`${base}/clients/${c.slug}`} className="no-underline">{c.name}</Link> : c.name} / {can(me, hubPage(hub, itemPage(i.kind))) ? <Link href={`${base}/clients/${c.slug}/${KIND_PATH[i.kind]}`} className="no-underline">{typeLabel(c, i.kind)}</Link> : typeLabel(c, i.kind)} / {monthLabel(i.period)}</div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="m-0 text-[clamp(32px,3.6vw,46px)]">{itemName(i)}</h1>
        <div className="flex items-center gap-2">{undo && <form action={undoAction.bind(null, id)}><Submit className="btn btn-sm">↶ Undo</Submit></form>}<StatusPill status={i.status} kind={i.kind} />{i.kind !== 'gbp' && !mk && i.indexStatus !== 'unknown' && <IndexPill status={i.indexStatus} />}</div>
      </div>
      <Stepper status={i.status} skipClient={skipClient} mkt={mk} />
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4">
          {editing ? (
            <form action={updateItem.bind(null, id)} className="panel grid gap-4">
              <ItemFields kind={i.kind} i={i} clientId={c.id} doc={article} />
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
                  {article ? <Article doc={article} /> : <p className="text-muted">No article text yet.</p>}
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
        <aside className="grid gap-4">
          {action}
          {i.liveUrl && i.kind !== 'gbp' && !mk && (
            <section className="sidebox"><h2>On Google{P?.periodStart && <span className="ml-1 normal-case tracking-normal"> · {shortDay(P.periodStart)} to {shortDay(P.periodEnd)}</span>}</h2>
              {P ? <div className="grid grid-cols-3 gap-2 text-center">{[['Clicks', P.clicks.toLocaleString('en-CA')], ['Times shown', P.impressions.toLocaleString('en-CA')], ['Avg position', P.position == null ? '—' : P.position.toFixed(1)]].map(([l, v]) => <div key={l} className="rounded-lg bg-[#1b1b1b] py-2"><b className="font-display text-2xl font-normal">{v}</b><div className="text-[11px] text-muted">{l}</div></div>)}</div>
                : <p className="sm">No Search Console numbers for this page yet.</p>}
              <p className="mt-2 text-xs"><Ext url={i.liveUrl} text="Open the live page ↗" /></p>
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
                  <p className="mt-2 text-xs text-muted">Checked against the strategy {when(ai.createdAt)}{ai.requestedBy ? ` by ${who(ai.requestedBy)}` : ', automatically when it went to Mark'}{ai.contentHash !== reviewHash(i) ? ' · it has changed since' : ''}</p>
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
          {isSuperAdmin(me) && <section className="sidebox">
            <h2>Tasks{itemTasks.length ? ` (${itemTasks.length})` : ''}</h2>
            {itemTasks.map((t) => <Link key={t.id} href={`${base}/tasks/${t.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm no-underline hover:bg-panel-2"><span className={`dot ${t.status === 'done' ? 'bg-green' : t.status === 'doing' ? 'bg-orange' : 'bg-muted'}`} /><span className={t.status === 'done' ? 'text-muted line-through' : ''}>{t.title}</span></Link>)}
            {!itemTasks.length && <p className="sm">No tasks for this one.</p>}
            <Link href={`${base}/tasks?new=1&item=${id}`} className="btn btn-sm mt-2">+ Add a task</Link>
          </section>}
          <details className="sidebox">
            <summary className="boxh m-0 cursor-pointer">History ({history.length})</summary>
            <ul className="mt-3 grid gap-1.5">{history.map((h, n) => <li key={n} className="text-[13px] text-muted"><b className="text-ink">{when(h.at)}</b> · {h.text}</li>)}</ul>
          </details>
        </aside>
      </div>
    </>
  )
}

function ActionBox({ title, quiet, children }: { title: string; quiet?: boolean; children: React.ReactNode }) {
  return <section className={`sidebox ${quiet ? '' : 'border-orange'}`}><h2 className={quiet ? '' : 'text-orange-soft'}>{title}</h2>{children}</section>
}
