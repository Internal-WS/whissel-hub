// A deliverable's History, newest first, like an order timeline: who did what and when, with a team-only note box at the
// top. The deliverable page builds the entries from item_events, status_log, qa_reviews and approvals. Never in the portal.
import { Submit } from './Buttons'

export type HistoryEntry = { at: Date; text: string; who?: string | null; detail?: string | null; tone?: 'good' | 'bad' | 'note' | null; undone?: boolean }

const TZ = 'America/Toronto'
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
const exact = (d: Date) => d.toLocaleString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ })
// "just now", "12 min ago", "3 h ago", "4 days ago", then the date
function since(d: Date, now: number) {
  const m = Math.floor((now - d.getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.floor(m / 60)} h ago`
  const days = Math.floor(m / 1440)
  return days < 14 ? `${days} day${days === 1 ? '' : 's'} ago` : d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: TZ })
}
function dayLabel(key: string, now: number) {
  const today = dayKey(new Date(now)), yesterday = dayKey(new Date(now - 864e5))
  if (key === today) return 'Today'
  if (key === yesterday) return 'Yesterday'
  const d = new Date(`${key}T12:00:00`)
  return d.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', ...(key.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) })
}
const DOT = { good: 'bg-green', bad: 'bg-red', note: 'bg-orange' } as const
const clock = () => Date.now() // a server component: rendered fresh for each request

export function History({ entries, note }: { entries: HistoryEntry[]; note?: (fd: FormData) => Promise<void> }) {
  const now = clock()
  const list = [...entries].sort((a, b) => b.at.getTime() - a.at.getTime())
  const days = [...new Set(list.map((e) => dayKey(e.at)))]
  return (
    <section id="history" className="panel mt-5 scroll-mt-6">
      <h2 className="boxh">History</h2>
      {note && (
        <form action={note} className="mb-2 grid gap-2">
          <textarea name="note" rows={2} maxLength={2000} required placeholder="Leave a note: timing, a decision, who’s doing what" aria-label="Note" />
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted">Team only. Clients never see the History.</span><Submit className="btn btn-sm">Add note</Submit></div>
        </form>
      )}
      {days.map((day) => (
        <div key={day}>
          <div className="mt-5 mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{dayLabel(day, now)}</div>
          <ol className="m-0 ml-1.5 grid gap-3 border-l border-line p-0 pl-5">
            {list.filter((e) => dayKey(e.at) === day).map((e, n) => (
              <li key={n} className="relative list-none">
                <span className={`absolute top-[7px] -left-[25px] size-2 rounded-full ring-4 ring-panel ${e.tone ? DOT[e.tone] : 'bg-muted'}`} aria-hidden />
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <p className="m-0 text-sm"><span className={e.undone ? 'text-muted line-through' : ''}>{e.text}</span>{e.undone && <span className="text-muted"> (undone)</span>}{e.who && <span className="text-muted"> · {e.who}</span>}</p>
                  <time dateTime={e.at.toISOString()} title={exact(e.at)} className="text-xs whitespace-nowrap text-muted">{since(e.at, now)}</time>
                </div>
                {e.detail && <p className={`mt-1.5 mb-0 rounded-lg px-3 py-2 text-sm whitespace-pre-line ${e.tone === 'bad' ? 'bg-red-bg' : 'bg-[#1b1b1b]'}`}>{e.detail}</p>}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {!list.length && <p className="sm mt-3">Nothing yet.</p>}
    </section>
  )
}
