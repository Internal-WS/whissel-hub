import { asc, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { strategyComments } from '@/db/schema'
import { portalPage } from '@/lib/portal'
import { when } from '@/lib/seo'
import { clientStrategy } from '@/lib/docflow'
import { Markdown } from '@/components/Markdown'
import { ScrollSpy } from '@/components/ScrollSpy'
import { Submit } from '@/components/Buttons'
import { portalStrategyComment, portalStrategyDecision } from '@/actions/portal'

// the client's SEO strategy: the version waiting for their approval, or else the approved one (src/lib/docflow.ts). Only
// the sections they can see, each with a place to comment. Approvers approve it or ask for changes here.
export default async function Strategy({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await portalPage(slug, (c) => c.seo)
  if (ctx.locked) return null
  const { client } = ctx
  const { waiting, shown } = await clientStrategy(client.id)
  const sections = (shown?.sections ?? []).filter((s) => s.clientVisible)
  const notes = sections.length ? await db.select().from(strategyComments).where(inArray(strategyComments.sectionId, sections.map((s) => s.id))).orderBy(asc(strategyComments.createdAt)) : []
  if (!shown || !sections.length) return <><h1 className="mb-5">Strategy</h1><p className="panel text-center text-muted">Your strategy will show here once it’s ready.</p></>
  return (
    <>
      <h1 className="mb-5">Strategy</h1>
      {waiting ? (
        <section className="panel mb-6 border-orange">
          <h2 className="text-orange-soft">Ready for your review</h2>
          <p className="sm">{waiting.submittedAt ? `Sent to you ${when(waiting.submittedAt)}. ` : ''}Read it through and ask about anything on the section itself. Then approve it, or tell us what to change.</p>
          {ctx.canApprove ? (
            <form action={portalStrategyDecision.bind(null, waiting.id)} className="mt-3 grid max-w-[75ch] gap-2">
              <label>Comments<textarea name="comment" rows={3} placeholder="Required if you’d like changes" /></label>
              <div className="flex flex-wrap gap-2"><Submit name="decision" value="approved">Approve the strategy</Submit><Submit name="decision" value="changes_requested" className="btn">Ask for changes</Submit></div>
            </form>
          ) : <p className="sm mt-2">Someone with approval rights on your account approves it.</p>}
        </section>
      ) : shown.submittedAt && shown.lockedAt ? <p className="sm -mt-3 mb-5">Approved {when(shown.lockedAt)}</p> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <ScrollSpy /><nav className="panel strat-nav" aria-label="Sections">{sections.map((s) => <a key={s.id} href={`#s-${s.id}`}>{s.title}</a>)}</nav>
        <div className="grid min-w-0 gap-5">
          {sections.map((s) => { const mine = notes.filter((n) => n.sectionId === s.id)
            return (
              <section key={s.id} id={`s-${s.id}`} className="panel min-w-0 scroll-mt-4">
                <div className="phase-bar"><h2>{s.title}</h2></div>
                {s.body.trim() ? <Markdown text={s.body} className="article article-strategy" /> : <p className="text-muted">Nothing written yet.</p>}
                <div className="mt-5 grid gap-2 border-t border-line pt-4">
                  <div className="boxh m-0">Questions and comments</div>
                  {mine.map((c) => <div key={c.id} className={`rounded-lg px-3 py-2 ${c.fromTeam ? 'bg-[#1b1b1b]' : 'bg-blue-bg'} ${c.resolvedAt ? 'opacity-60' : ''}`}><div className="text-xs text-muted"><b className="text-ink">{c.authorName || (c.fromTeam ? 'Whissel Strategies' : 'You')}</b> · {c.fromTeam ? 'Whissel' : client.name} · {when(c.createdAt)}{c.resolvedAt ? ' · answered' : ''}</div><p className="mt-1 text-sm whitespace-pre-line">{c.body}</p></div>)}
                  <form action={portalStrategyComment.bind(null, s.id)} className="flex gap-2"><input name="body" placeholder="Ask a question about this section" aria-label="Comment" required /><Submit className="btn btn-sm flex-none">Send</Submit></form>
                </div>
              </section>
            ) })}
        </div>
      </div>
    </>
  )
}
