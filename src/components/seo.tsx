// Small pieces shared by the SEO Hub pages.
import Link from 'next/link'
import { STATUS_PILL, INDEX_LABEL, INDEX_PILL, statusLabel, monthLabel, addMonths, thisMonth, mParam } from '@/lib/seo'
import { shortUrl } from '@/lib/format'
import { LinkSelect } from './LinkSelect'

export const StatusPill = ({ status, kind }: { status: string; kind?: string }) => <span className={`pill ${STATUS_PILL[status] ?? ''}`}>{statusLabel(status, kind)}</span>

export const IndexPill = ({ status }: { status: string | null }) =>
  !status || status === 'unknown' ? <span className="sm">—</span> : <span className={`pill ${INDEX_PILL[status] ?? ''}`}>{INDEX_LABEL[status] ?? status}</span>

export const Ext = ({ url, text }: { url: string | null | undefined; text?: string }) => {
  if (!url) return <span className="sm">—</span>
  const first = url.split('\n')[0].trim()
  return /^https?:\/\//i.test(first) ? <a href={first} target="_blank" rel="noopener noreferrer" className="break-all text-orange-soft">{text ?? shortUrl(first)}</a> : <span className="sm">{shortUrl(first)}</span>
}

// delivery bar: orange = live, light orange = in QA or approved, grey = draft, dark = not started
export function DeliveryBar({ live, sched, review, draft, target, thin }: { live: number; sched: number; review: number; draft: number; target: number; thin?: boolean }) {
  const max = Math.max(target, live + sched + review + draft, 1), w = (n: number) => `${(n / max) * 100}%`
  return (
    <div className={`dbar ${thin ? 'h-1.5' : 'h-2.5'}`} role="img" aria-label={`${live} live, ${sched} scheduled, ${review} in review, ${draft} in draft, target ${target}`}>
      <i className="s-live" style={{ width: w(live) }} /><i className="s-sched" style={{ width: w(sched) }} /><i className="s-review" style={{ width: w(review) }} /><i className="s-draft" style={{ width: w(draft) }} />
    </div>
  )
}
export const BarLegend = () => (
  <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
    {[['s-live', 'Live'], ['s-sched', 'Approved or scheduled'], ['s-review', 'In review'], ['s-draft', 'Draft'], ['bg-panel-2', 'Not started']].map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><i className={`inline-block size-2.5 rounded-sm ${c}`} />{l}</span>)}
  </div>
)

// the one month picker everywhere: "This month", ←, a dropdown of months, →. href builds the address for a month;
// max is the last month that can be picked (e.g. this month, for numbers)
export function MonthStep({ month, href, max }: { month: string; href: (m: string) => string; max?: string }) {
  const next = addMonths(month, 1), last = max ?? addMonths(thisMonth(), 12)
  const months: string[] = []
  for (let x = last > month ? last : month; months.length < 60 && x >= addMonths(thisMonth(), -24); x = addMonths(x, -1)) months.push(x)
  if (!months.includes(month)) months.push(month)
  return (
    <nav className="mstep" aria-label="Month">
      {month !== thisMonth() && <Link className="today" href={href(thisMonth())}>This month</Link>}
      <Link href={href(addMonths(month, -1))} aria-label="Previous month">←</Link>
      <LinkSelect label="Month" current={month} options={months.map((x) => ({ value: x, label: monthLabel(x), href: href(x) }))} />
      {!max || next <= max ? <Link href={href(next)} aria-label="Next month">→</Link> : <span className="w-9" />}
    </nav>
  )
}
// the reporting period as a dropdown, in the same box as the month picker
export const PeriodSelect = ({ current, options }: { current: string; options: { value: string; label: string; href: string }[] }) => (
  <div className="mstep"><LinkSelect label="Reporting period" current={current} options={options} /></div>
)
export const monthQuery = (m: string, extra: Record<string, string> = {}) => {
  const p = new URLSearchParams(extra); if (m !== thisMonth()) p.set('m', mParam(m)); for (const [k, v] of [...p]) if (!v) p.delete(k)
  return p.size ? `?${p}` : ''
}

// the progress line on an item: its workflow's steps ([key, label]), the current one, and whether it was sent back
export function Stepper({ steps, current, back }: { steps: readonly (readonly [string, string])[]; current: string | null | undefined; back?: boolean }) {
  const cur = steps.findIndex(([k]) => k === current)
  return (
    <ol className="stepper" aria-label="Progress">
      {steps.map(([k, l], n) => <li key={k} className={n < cur ? 'done' : n === cur ? (back ? 'cur back' : 'cur') : ''} aria-current={n === cur ? 'step' : undefined}><span className="sdot" /><span>{l}</span></li>)}
    </ol>
  )
}

// how a page could show on Google
export function Serp({ site, slug, title, desc }: { site: string | null; slug: string | null; title: string | null; desc: string | null }) {
  if (!title && !desc) return null
  const t = title || '', d = desc || ''
  return (
    <div className="rounded-lg bg-white p-4 font-[arial,sans-serif] text-[#202124]">
      <div className="text-xs text-[#4d5156]">{shortUrl(site || '')}{slug ? ` › ${slug}` : ''}</div>
      <div className="mt-1 text-lg leading-snug text-[#1a0dab]">{t.length > 60 ? t.slice(0, 58) + '…' : t}</div>
      <div className="mt-1 text-sm text-[#4d5156]">{d.length > 160 ? d.slice(0, 157) + '…' : d}</div>
    </div>
  )
}
