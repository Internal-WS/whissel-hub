// The Plan tab's "Write with Claude": a month's planned keywords, each approved one by one or all at once by someone with
// Content calendar: Sign off, then written by the Claude API writer (src/lib/aiWriter.ts) and sent to QA1. What Claude
// flags or couldn't write comes back here with its reason, to send back or write by hand on Content writing.
import Link from 'next/link'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems, type clients } from '@/db/schema'
import { WRITER_KINDS, dailyCap, spentToday, writerProblems } from '@/lib/aiWriter'
import { writerOn } from '@/lib/writerEnv'
import { cap, hasIntent, intentLabel, itemHref, monthLabel, statusLabel, typeOne } from '@/lib/seo'
import { approveForWriting, cancelWriting, retryWriting } from '@/actions/aiWriter'

type Client = Pick<typeof clients.$inferSelect, 'id' | 'slug' | 'contentTypes'>

export async function WriterPanel({ client, month, canApprove }: { client: Client; month: string; canApprove: boolean }) {
  const rows = (await db.select().from(contentItems).where(and(eq(contentItems.clientId, client.id), eq(contentItems.period, month),
    inArray(contentItems.kind, WRITER_KINDS), inArray(contentItems.status, ['planned', 'drafting', 'needs_image'])))
    .orderBy(contentItems.kind, contentItems.keyword))
    .filter((r) => (r.keyword || r.title) && (!(r.content ?? '').trim() || r.aiStatus))
  if (!rows.length) return null
  const [spent, missing] = [await spentToday(), await writerProblems()]
  const waiting = rows.filter((r) => !r.aiStatus && !(r.content ?? '').trim() && !(hasIntent(r.kind) && !r.intent))
  const at = [client.id, client.slug, month] as const

  const state = (r: (typeof rows)[number]) => {
    const note = r.aiNote && <span className="sm block whitespace-pre-line">{r.aiNote}</span>
    switch (r.aiStatus) {
      case 'queued': return <span className="pill pill-blue">Queued</span>
      case 'writing': return <span className="pill pill-orange">Claude is writing it</span>
      case 'written': return <span className="grid gap-1"><span className="pill pill-green w-fit">Written · {statusLabel(r.status, r.kind)}</span>{note}</span>
      case 'flagged': return <span className="grid gap-1"><span className="pill pill-amber w-fit">Flagged by Claude</span>{note}</span>
      case 'failed': return <span className="grid gap-1"><span className="pill pill-red w-fit">Couldn’t write it</span>{note}</span>
      default: return hasIntent(r.kind) && !r.intent ? <span className="text-[13px] text-amber">Needs a search intent first</span> : (r.content ?? '').trim() ? <span className="sm">Started by hand</span> : <span className="sm">Waiting for approval</span>
    }
  }

  return (
    <section className="panel mt-8 grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0 text-[22px]">Write with Claude <span className="sm">· {monthLabel(month)}</span></h3>
        <span className="sm">Today: about ${spent.toFixed(2)} of ${dailyCap()}</span>
      </div>
      <p className="sm m-0 max-w-3xl">
        Approve each keyword once it’s agreed. Claude writes them one at a time in full with the agency’s writing skill, adds photos from the library and sends each to QA1, saved as the person who approved it.
        If it finds cannibalization it stops and the reason shows here. To write one yourself instead, use <Link href="/seo/writing" className="text-orange-soft">Content writing</Link>.
      </p>
      {!writerOn() ? <p className="m-0 text-[13px] text-muted">Approved keywords wait in the writing queue. Claude picks them up through the hub’s connector (list_queue), writes them with the agency’s skill and sends each to QA1; the Claude API writer is off on this server.</p>
        : missing.length > 0 && (<p className="m-0 text-[13px] text-amber">The Claude API writer isn’t running on this server yet, so approved keywords wait in the queue. Still needed: {missing.join(', ')}. Settings in .env need a restart of the hub.</p>)}
      <form action={approveForWriting.bind(null, ...at)} className="grid gap-3">
        <div className="overflow-x-auto"><table className="table">
          <thead><tr>{canApprove && <th className="w-8" />}<th>Keyword</th><th>Type</th><th>State</th><th /></tr></thead>
          <tbody>{rows.map((r) => {
            const open = canApprove && !r.aiStatus && !(r.content ?? '').trim() && !(hasIntent(r.kind) && !r.intent)
            return (
              <tr key={r.id}>
                {canApprove && <td>{open && <input type="checkbox" name="ids" value={r.id} aria-label={`Approve ${r.keyword || r.title}`} />}</td>}
                <td><Link href={itemHref(r)} className="font-semibold">{r.keyword || r.title}</Link>{hasIntent(r.kind) && r.intent && <span className="sm block">{intentLabel(r.intent)}</span>}</td>
                <td className="sm">{cap(typeOne(client, r.kind))}</td>
                <td className="max-w-md">{state(r)}</td>
                <td className="text-right whitespace-nowrap">{canApprove && (
                  r.aiStatus === 'queued' ? <button formAction={cancelWriting.bind(null, ...at, r.id, '')} className="btn btn-sm btn-ghost">Take back</button>
                  : r.aiStatus === 'flagged' ? <><button formAction={retryWriting.bind(null, ...at, r.id, true, '')} className="btn btn-sm">Write anyway</button> <button formAction={retryWriting.bind(null, ...at, r.id, false, '')} className="btn btn-sm btn-ghost">Check again</button></>
                  : r.aiStatus === 'failed' ? <button formAction={retryWriting.bind(null, ...at, r.id, false, '')} className="btn btn-sm">Retry</button> : null
                )}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
        {canApprove && waiting.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm">Approve the ticked ones</button>
            <button name="all" value="1" className="btn btn-sm">Approve all {waiting.length} waiting</button>
          </div>
        )}
        {!canApprove && <p className="sm m-0">Approving keywords needs Content calendar: Sign off. A super admin can change your Page access.</p>}
      </form>
    </section>
  )
}
