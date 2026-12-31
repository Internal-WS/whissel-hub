import Link from 'next/link'
import { Fragment } from 'react'
import { and, gte, inArray, lte, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentItems } from '@/db/schema'
import { seoClients } from '@/lib/seoData'
import { addMonths, monthLabel, typesFor } from '@/lib/seo'
import { ClientLogo } from '@/components/ClientLogo'

// The planning board (the Plan page before a client is picked, and the Dashboard's Planning toggle): a card per SEO
// client about planning, not delivery. A bar for each of four months (the chosen one and the three after it) filled
// against the client's monthly target (signed off, then still to sign off), and each type for the first month. Clients
// with something to do come first: the chosen month short of its target, keywords to sign off, next month short.
// `by` switches each card's bars between the four months and the chosen month's content types; `link` builds the toggle's addresses
export async function PlanBoard({ month, by = 'month', link }: { month: string; by?: 'month' | 'type'; link: (by: 'month' | 'type') => string }) {
  const months = [0, 1, 2, 3].map((k) => addMonths(month, k)), last = months[3]
  const { clients: list } = await seoClients()
  const counts = list.length ? await db.select({ clientId: contentItems.clientId, kind: contentItems.kind, period: contentItems.period, status: contentItems.status, n: sql<number>`count(*)::int` })
    .from(contentItems)
    .where(and(inArray(contentItems.clientId, list.map((c) => c.id)), gte(contentItems.period, month), lte(contentItems.period, last)))
    .groupBy(contentItems.clientId, contentItems.kind, contentItems.period, contentItems.status) : []

  const cards = list.map((c) => {
    const types = typesFor(c, 'seo'), kinds = new Set(types.map((t) => t.kind))
    const mine = counts.filter((r) => r.clientId === c.id && kinds.has(r.kind))
    const n = (f: (r: (typeof mine)[number]) => boolean) => mine.filter(f).reduce((a, r) => a + r.n, 0)
    const target = types.reduce((a, t) => a + t.target, 0)
    const strip = months.map((m) => ({ m, planned: n((r) => r.period === m), signoff: n((r) => r.period === m && r.status === 'planned') }))
    const signoff = strip[0].signoff + strip[1].signoff, gap = Math.max(0, target - strip[0].planned), gapNext = Math.max(0, target - strip[1].planned)
    const perType = types.map((t) => ({ ...t, n: n((r) => r.period === month && r.kind === t.kind), signoff: n((r) => r.period === month && r.kind === t.kind && r.status === 'planned') }))
    const href = `/seo/plan?c=${c.slug}`
    return { c, target, strip, perType, href, rank: gap ? 0 : signoff ? 1 : gapNext ? 2 : 3 }
  }).sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name))

  if (!cards.length) return <p className="panel text-center text-muted">No SEO clients yet. Give a client SEO deliverables in the Agency Hub (Settings).</p>
  const ready = cards.filter((x) => x.rank === 3).length
  // the whole agency's month: planned against every client's target (a client over its target counts only up to it)
  const all = (() => {
    const target = cards.reduce((a, x) => a + x.target, 0)
    const planned = cards.reduce((a, x) => a + (x.target ? Math.min(x.strip[0].planned, x.target) : 0), 0)
    const toSign = cards.reduce((a, x) => a + (x.target ? Math.min(x.strip[0].signoff, x.target) : 0), 0)
    const signed = Math.max(0, planned - toSign)
    return { target, planned, toSign, signed, pct: target ? Math.round((planned / target) * 100) : 0, w: (v: number) => (target ? (v / target) * 100 : 0) }
  })()
  // a month's bar against the target: signed off in the gradient, still to sign off in grey (a client with no target: full once it has any)
  const bar = (planned: number, signoff: number, target: number) => {
    const of = target || planned || 1, signed = Math.min(of, Math.max(0, planned - signoff)), toSign = Math.min(of - signed, signoff)
    return (
      <div className="flex h-2 overflow-hidden rounded-full bg-[#1a1a1a] ring-1 ring-line">
        <i className="bg-grad" style={{ width: `${(signed / of) * 100}%` }} />
        <i className="bg-[#6b6b6b]" style={{ width: `${(toSign / of) * 100}%` }} />
      </div>
    )
  }

  return (
    <>
      <section className="panel mb-4 grid gap-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="flex items-center gap-3"><span className="text-[13px] font-medium text-muted">{monthLabel(month)} planning</span>
            <nav className="seg text-[13px]" aria-label="Bars by"><Link href={link('month')} aria-current={by === 'month' ? 'page' : undefined}>Months</Link><Link href={link('type')} aria-current={by === 'type' ? 'page' : undefined}>Content types</Link></nav></span>
          <span className="text-sm"><b className="tabular-nums">{all.planned}</b><span className="text-muted"> of {all.target} planned · {all.pct}%</span></span>
        </div>
        <div className="flex h-3 overflow-hidden rounded-full bg-[#1b1b1b]" role="progressbar" aria-valuemin={0} aria-valuemax={all.target} aria-valuenow={all.planned} aria-label={`${all.planned} of ${all.target} planned for ${monthLabel(month)}`}>
          <i className="bg-grad" style={{ width: `${all.w(all.signed)}%` }} title={`${all.signed} signed off`} />
          <i className="bg-[#6b6b6b]" style={{ width: `${all.w(all.toSign)}%` }} title={`${all.toSign} to sign off`} />
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm bg-grad" />Signed off ({all.signed})</span>
          <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm bg-[#6b6b6b]" />To sign off ({all.toSign})</span>
          <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm bg-[#1b1b1b] ring-1 ring-line" />Still to plan ({Math.max(0, all.target - all.planned)})</span>
          <span className="ml-auto">{ready} of {cards.length} clients fully planned for {monthLabel(month)} and {monthLabel(months[1])}</span>
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ c, target, strip, perType, href }) => (
          <article key={c.id} className="panel relative flex flex-col gap-3 hover:ring-1 hover:ring-orange">
            <header className="flex items-center gap-3">
              <ClientLogo client={c} size={32} />
              <Link href={href} className="min-w-0 flex-1 truncate font-bold no-underline after:absolute after:inset-0">{c.name}</Link>
              <span className="sm whitespace-nowrap">{target ? `${target} a month` : 'No target'}</span>
            </header>

            {(() => {
              const rows = by === 'type'
                ? perType.map((t) => ({ key: t.kind, label: t.short, hot: t.target > 0 && t.n >= t.target, planned: t.n, signoff: t.signoff, of: t.target }))
                : strip.map((s, i) => ({ key: s.m, label: monthLabel(s.m).slice(0, 3), hot: i === 0, planned: s.planned, signoff: s.signoff, of: target }))
              return (
                <div className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-3 gap-y-1.5 text-[12.5px]" role="img"
                  aria-label={rows.map((r) => `${r.label}: ${r.planned} of ${r.of}${r.signoff ? `, ${r.signoff} to sign off` : ''}`).join('; ')}>
                  {rows.map((r) => (
                    <Fragment key={r.key}>
                      <span className={`${by === 'type' ? 'max-w-24 truncate' : 'w-7'} font-semibold ${r.hot ? 'text-orange-soft' : 'text-muted'}`}>{r.label}</span>
                      {bar(r.planned, r.signoff, r.of)}
                      <span className="text-right tabular-nums whitespace-nowrap"><b>{r.planned}</b><span className="text-muted">/{r.of || '–'}</span></span>
                      <span className="min-w-[5.5rem] text-[11.5px] whitespace-nowrap text-muted">{r.signoff > 0 ? `${r.signoff} to sign off` : ''}</span>
                    </Fragment>
                  ))}
                </div>
              )
            })()}

            {by === 'month' && perType.length > 1 && (
              <ul className="mt-auto flex flex-wrap gap-1.5 border-t border-line pt-3">
                {perType.map((t) => (
                  <li key={t.kind} className={`rounded-full px-2.5 py-0.5 text-[12px] ${t.target && t.n >= t.target ? 'bg-orange-bg text-orange-soft' : t.n ? 'bg-panel-2' : 'bg-panel-2 text-muted'}`}>
                    {t.short} <b className="tabular-nums">{t.n}</b><span className="opacity-70">/{t.target || '–'}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
    </>
  )
}
