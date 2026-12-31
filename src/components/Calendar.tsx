import Link from 'next/link'
import { LIVE, dayOf, itemName, itemHref, torontoDay, statusLabel } from '@/lib/seo'

type CalItem = { id: string; kind: string; status: string; slot: number | null; period: string | null; keyword: string | null; title: string | null; publishDate: string | null; publishedAt: Date | null }

// one colour per stage, so a month can be read at a glance
export const chipState = (s: string) => (LIVE.includes(s) ? 'live' : ['changes_requested', 'qa_failed'].includes(s) ? 'attn' : ['approved', 'scheduled'].includes(s) ? 'ready' : ['planned', 'ready', 'drafting'].includes(s) ? 'draft' : 'wip')

export function Chip({ i, short, prefix }: { i: CalItem; short: string; prefix?: string }) {
  const st = chipState(i.status), name = itemName(i)
  return (
    <Link href={itemHref(i)} className={`chip ${st}`} title={`${prefix ? prefix + ' · ' : ''}${name} · ${statusLabel(i.status, i.kind)}`}>
      <span className="k"><span>{short}</span>{st === 'live' && <span aria-label="Live">✓ Live</span>}</span><span className="t">{prefix ? `${prefix}: ` : ''}{name}</span>
    </Link>
  )
}

export function MonthCalendar<T extends CalItem>({ month, items, chip }: { month: string; items: T[]; chip: (i: T) => React.ReactNode }) {
  const y = +month.slice(0, 4), mo = +month.slice(5, 7) - 1, days = new Date(y, mo + 1, 0).getDate(), lead = (new Date(y, mo, 1).getDay() + 6) % 7, today = torontoDay()
  const byDay = new Map<string, T[]>()
  for (const i of items) { const d = dayOf(i); if (d && d.slice(0, 7) === month.slice(0, 7)) byDay.set(d, [...(byDay.get(d) ?? []), i]) }
  const cells: React.ReactNode[] = []
  for (let n = 0; n < lead; n++) cells.push(<div key={`l${n}`} className="day out" aria-hidden />)
  for (let d = 1; d <= days; d++) {
    const iso = `${month.slice(0, 8)}${String(d).padStart(2, '0')}`, list = (byDay.get(iso) ?? []).sort((a, b) => a.kind.localeCompare(b.kind)), wk = [5, 6].includes((lead + d - 1) % 7)
    cells.push(<div key={iso} className={`day${wk ? ' wkend' : ''}${iso === today ? ' today' : ''}`}><div className="dn">{d}</div>{list.map((i) => <div key={i.id}>{chip(i)}</div>)}</div>)
  }
  while (cells.length % 7) cells.push(<div key={`t${cells.length}`} className="day out" aria-hidden />)
  return <div className="cal" role="grid">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <div key={w} className="wd">{w}</div>)}{cells}</div>
}

export const CalLegend = () => (
  <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">{[['live', 'Live'], ['ready', 'Approved'], ['wip', 'In review'], ['draft', 'Draft'], ['attn', 'Needs attention']].map(([c, l]) => <span key={c} className="flex items-center gap-1.5"><i className={`chip ${c} m-0 inline-block size-3 p-0 ring-1 ring-white/15`} />{l}</span>)}</div>
)
