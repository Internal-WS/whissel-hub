import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, comments, pageMetrics } from '@/db/schema'
import { portalPage, VISIBLE, CLIENT_LABEL } from '@/lib/portal'
import { itemRights } from '@/lib/access'
import { fmtBytes, shortDay } from '@/lib/format'
import { LIVE, monthLabel, itemName, typeLabel, when, words, pageKeyOf } from '@/lib/seo'
import { Article } from '@/components/Article'
import { articleFor } from '@/lib/article'
import { itemImages } from '@/lib/libraryData'
import { itemAttachments } from '@/lib/fileData'
import { MarketingView } from '@/components/MarketingView'
import { Serp, Ext } from '@/components/seo'
import { Submit } from '@/components/Buttons'
import { portalDecision, portalComment } from '@/actions/portal'
import { StatusTag } from '../../StatusTag'

const STEPS = [['client_review', 'Your review'], ['approved', 'Approved'], ['live', 'Live']] as const

// one deliverable as the client sees it: the work, their decision, and comments both sides can read
export default async function PortalItem({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ run?: string }> }) {
  const { slug, id } = await params
  const ctx = await portalPage(slug)
  if (ctx.locked) return null
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { client } = ctx, base = `/portal/${slug}`, run = (await searchParams).run === '1'
  const [i] = await db.select().from(contentItems).where(and(eq(contentItems.id, id), eq(contentItems.clientId, client.id), inArray(contentItems.status, VISIBLE)))
  if (!i) notFound()
  // the team, previewing: what their page access lets them do to this item
  const teamRights = ctx.team ? itemRights(ctx.me, i.kind, i.status) : null
  const approve = teamRights ? teamRights.client : ctx.canApprove, commentOk = teamRights ? teamRights.comment : true
  const [notes, metrics, waiting, imgs, atts] = await Promise.all([
    db.select().from(comments).where(and(eq(comments.itemId, id), eq(comments.internal, false))).orderBy(asc(comments.createdAt)),
    i.liveUrl && LIVE.includes(i.status) ? db.select().from(pageMetrics).where(and(eq(pageMetrics.clientId, client.id), eq(pageMetrics.pageKey, pageKeyOf(i.liveUrl)))) : Promise.resolve([]),
    run ? db.select({ id: contentItems.id }).from(contentItems).where(and(eq(contentItems.clientId, client.id), eq(contentItems.status, 'client_review'))) : Promise.resolve([]),
    itemImages(id, client.id, true),
    itemAttachments(id, true),
  ])
  const cur = STEPS.findIndex(([k]) => k === (LIVE.includes(i.status) ? 'live' : i.status === 'scheduled' ? 'approved' : i.status)), P = metrics[0]
  const mkView = ['ad', 'video', 'graphic'].includes(i.kind)
  const at = waiting.findIndex((w) => w.id === id), next = waiting[at + 1] ?? (at > 0 ? waiting[0] : null)
  return (
    <>
      {run && at >= 0 && (
        <div className="panel mb-4 flex flex-wrap items-center justify-between gap-3 border-orange py-3">
          <div><b>Review session</b> <span className="sm">· {at + 1} of {waiting.length} waiting</span></div>
          <div className="flex gap-2">{next && next.id !== id && <Link href={`${base}/items/${next.id}?run=1`} className="btn btn-sm">Skip for now →</Link>}<Link href={`${base}/review`} className="btn btn-sm btn-ghost">Exit</Link></div>
        </div>
      )}
      <div className="crumbs"><Link href={`${base}/review`} className="no-underline">Review</Link> / {typeLabel(client, i.kind)} / {monthLabel(i.period)}</div>
      <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="m-0 text-[clamp(32px,3.6vw,46px)]">{i.kind === 'gbp' ? itemName(i) : i.title || i.keyword}</h1><StatusTag status={i.status} /></div>
      {i.status !== 'changes_requested' && <ol className="stepper" aria-label="Progress">{STEPS.map(([k, l], n) => <li key={k} className={n < cur ? 'done' : n === cur ? 'cur' : ''} aria-current={n === cur ? 'step' : undefined}><span className="sdot" /><span>{l}</span></li>)}</ol>}
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4">
          <article className="panel p-7">
            {mkView ? <MarketingView i={i} client={client} /> : i.kind === 'gbp' ? (
              <>
                <p className="sm">GMB post · {i.category || 'Update'} · Button: <b className="text-ink">{i.cta || '—'}</b>{i.publishDate && <> · Goes out {shortDay(i.publishDate)}</>}</p>
                <p className="mt-4 text-[17px] leading-relaxed whitespace-pre-line">{i.body || 'No copy yet.'}</p>
                {i.linkedUrl && <p className="sm mt-4">Links to <Ext url={i.linkedUrl} /></p>}
              </>
            ) : (
              <>
                <div className="font-sans text-[28px] leading-tight font-bold">{i.title || i.keyword}</div>
                <p className="sm mt-2 mb-6">{[i.content && `${words(i.content).toLocaleString()} words`, i.publishDate && `Goes live ${shortDay(i.publishDate)}`].filter(Boolean).join(' · ')}</p>
                {i.content ? <Article doc={articleFor(i)} h1={i.h1} /> : <p className="text-muted">No text yet.</p>}
              </>
            )}
          </article>
          {imgs.length > 0 && (
            <section className="panel">
              <h2 className="mt-0 mb-3">Images</h2>
              <div className="lib-grid">{imgs.map((im) => <a key={im.useId} href={im.full} target="_blank" rel="noopener noreferrer" className="lib-card"><span className="lib-thumb"><img src={im.preview} alt={im.alt} loading="lazy" />{im.featured && <span className="lib-badges"><span className="pill pill-orange">Featured</span></span>}</span></a>)}</div>
            </section>
          )}
          {atts.length > 0 && (
            <section className="panel">
              <h2 className="mt-0 mb-3">Files</h2>
              <ul className="m-0 list-none p-0">
                {atts.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2 last:border-b-0">
                    <a href={`/files/${f.id}`} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate font-semibold no-underline hover:underline">{f.name}</a>
                    <span className="text-xs text-muted">{fmtBytes(f.size)}</span>
                    <a href={`/files/${f.id}?download`} className="btn btn-sm btn-ghost">Download</a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!mkView && i.kind !== 'gbp' && (i.metaTitle || i.metaDescription) && <section><div className="boxh">How it could look on Google</div><Serp site={client.website} slug={i.urlSlug} title={i.metaTitle} desc={i.metaDescription} /></section>}
        </div>
        <aside className="grid gap-4">
          {i.status === 'client_review' ? (approve ? (
            <section className="sidebox border-orange">
              <h2 className="text-orange-soft">Your decision</h2>
              <form action={portalDecision.bind(null, id)} className="grid gap-2">
                {run && <input type="hidden" name="run" value="1" />}
                <input type="hidden" name="decision" value="approved" />
                <input name="comment" placeholder="Optional note" aria-label="Optional note" />
                <Submit>Approve</Submit>
              </form>
              <form action={portalDecision.bind(null, id)} className="mt-4 grid gap-2 border-t border-line pt-4">
                {run && <input type="hidden" name="run" value="1" />}
                <input type="hidden" name="decision" value="changes_requested" />
                <label>Or tell us what to change<textarea name="comment" rows={3} required placeholder="e.g. Please mention our new Mississauga hours in the second paragraph" /></label>
                <Submit className="btn">Request changes</Submit>
              </form>
            </section>
          ) : <section className="sidebox"><h2>Waiting for sign-off</h2><p className="sm">Someone with approval rights on your account signs this off.</p></section>) : (
            <section className="sidebox"><h2>{CLIENT_LABEL[i.status]}</h2><p className="sm">{i.status === 'changes_requested' ? 'We’re updating this with your notes. It comes back to you when it’s ready.' : LIVE.includes(i.status) ? 'This is live.' : 'Approved. We’ll publish it on schedule.'}</p>{i.liveUrl && LIVE.includes(i.status) && <p className="mt-2"><Ext url={i.liveUrl} text="View it live ↗" /></p>}</section>
          )}
          {P && <section className="sidebox"><h2>On Google · {shortDay(P.periodStart)} to {shortDay(P.periodEnd)}</h2><div className="grid grid-cols-3 gap-2 text-center">{[['Clicks', P.clicks.toLocaleString('en-CA')], ['Times shown', P.impressions.toLocaleString('en-CA')], ['Avg position', P.position?.toFixed(1) ?? '—']].map(([l, v]) => <div key={l} className="rounded-lg bg-[#1b1b1b] py-2"><b className="font-display text-2xl font-normal">{v}</b><div className="text-[11px] text-muted">{l}</div></div>)}</div></section>}
          <section className="sidebox">
            <h2>Comments{notes.length ? ` (${notes.length})` : ''}</h2>
            <div className="grid gap-2.5">{notes.map((n) => <div key={n.id} className="rounded-lg bg-[#1b1b1b] px-3 py-2"><div className="text-xs text-muted"><b className="text-ink">{n.author || 'Someone'}</b> · {when(n.createdAt)}</div><p className="mt-1 text-sm whitespace-pre-line">{n.body}</p></div>)}{!notes.length && <p className="sm">No comments yet.</p>}</div>
            {commentOk && <form action={portalComment.bind(null, id)} className="mt-3 grid gap-2"><textarea name="body" rows={2} required placeholder="Ask a question or leave a note" aria-label="Comment" /><div><Submit className="btn btn-sm">Comment</Submit></div></form>}
          </section>
        </aside>
      </div>
    </>
  )
}
