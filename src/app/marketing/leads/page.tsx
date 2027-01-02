import Link from 'next/link'
import { and, count, desc, eq, ne } from 'drizzle-orm'
import { db } from '@/db'
import { clients, leads } from '@/db/schema'
import { leadsByMonth } from '@/lib/adsData'
import { LEAD_SOURCE, MONTHS, leadDay } from '@/lib/leads'
import { torontoDay } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { ClientLogo } from '@/components/ClientLogo'
import { LeadPill } from '@/components/LeadPill'
import { RowLink } from '@/components/Buttons'
import { requirePage } from '@/lib/perm'
import { hiddenIds, notHidden } from '@/lib/hidden'

// every client's leads by month for a year, the totals, and the latest leads
export default async function LeadsOverview({ searchParams }: { searchParams: Promise<{ y?: string }> }) {
  await requirePage('marketing')
  const curY = +torontoDay().slice(0, 4), nowM = +torontoDay().slice(5, 7), y = Number((await searchParams).y) || curY
  const hidden = await hiddenIds()
  const [list, grid, latest, [fresh], [guess]] = await Promise.all([
    db.select().from(clients).where(and(eq(clients.active, true), notHidden(clients.id, hidden))).orderBy(clients.name),
    leadsByMonth(y),
    db.select({ l: leads, name: clients.name, slug: clients.slug }).from(leads).innerJoin(clients, eq(clients.id, leads.clientId)).where(and(ne(leads.status, 'spam'), notHidden(leads.clientId, hidden))).orderBy(desc(leads.receivedAt)).limit(12),
    db.select({ n: count() }).from(leads).where(eq(leads.status, 'new')),
    db.select({ n: count() }).from(leads).where(and(eq(leads.status, 'new'), eq(leads.spamGuess, true))),
  ])
  const withLeads = new Set(grid.map((r) => r.clientId)), cols = list.filter((c) => c.leadsEnabled || withLeads.has(c.id))
  const at = (cid: string, m: number) => grid.find((r) => r.clientId === cid && r.month === m)
  const n = (cid: string, m: number) => at(cid, m)?.n ?? 0
  const monthTot = (m: number) => cols.reduce((a, c) => a + n(c.id, m), 0), colTot = (cid: string) => MONTHS.reduce((a, _, i) => a + n(cid, i + 1), 0)
  const yearTot = MONTHS.reduce((a, _, i) => a + monthTot(i + 1), 0)
  const thisM = y === curY ? nowM : 12, lastM = thisM - 1
  const ch = lastM >= 1 && monthTot(lastM) ? Math.round(((monthTot(thisM) - monthTot(lastM)) / monthTot(lastM)) * 100) : null
  return (
    <>
      <PageHead title="Leads">
        <nav className="mstep" aria-label="Year"><Link href={`/marketing/leads?y=${y - 1}`} aria-label="Previous year">←</Link><span className="mlabel">{y}</span>{y < curY ? <Link href={`/marketing/leads?y=${y + 1}`} aria-label="Next year">→</Link> : <span className="w-9" />}</nav>
      </PageHead>
      <div className="stats grid-cols-2 lg:grid-cols-4">
        <div className="stat"><span>Leads · {MONTHS[thisM - 1]}</span><b>{monthTot(thisM)}</b><small>{ch == null ? 'Spam left out' : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch)}% on ${MONTHS[lastM - 1]}`}</small></div>
        <div className="stat"><span>Leads · {y}</span><b>{yearTot}</b><small>{cols.length} client{cols.length === 1 ? '' : 's'}</small></div>
        <div className="stat"><span>Not contacted yet</span><b>{fresh.n - guess.n}</b><small>{guess.n ? `+ ${guess.n} that look like spam` : 'Status “New”'}</small></div>
        <div className="stat"><span>Won · {MONTHS[thisM - 1]}</span><b>{cols.reduce((a, c) => a + (at(c.id, thisM)?.won ?? 0), 0)}</b><small>Marked won by the team</small></div>
      </div>
      {cols.length ? (
        <>
          <div className="panel overflow-x-auto p-1.5"><table className="table">
            <thead><tr><th>Month</th>{cols.map((c) => <th key={c.id} className="num"><Link href={`/marketing/clients/${c.slug}/leads?m=all`} className="inline-flex items-center gap-2 no-underline normal-case tracking-normal hover:text-ink"><ClientLogo client={c} size={20} />{c.name}</Link></th>)}<th className="num">Total</th></tr></thead>
            <tbody>{MONTHS.map((mn, i) => { const m = i + 1, ym = `${y}-${String(m).padStart(2, '0')}`, future = y === curY && m > nowM, now = y === curY && m === nowM
              return (
                <tr key={mn} className={`${now ? 'bg-orange-bg/40' : ''} ${future ? 'text-muted' : ''}`}>
                  <td>{mn}{now && <span className="sm"> · now</span>}</td>
                  {cols.map((c) => <td key={c.id} className="num">{future ? '' : n(c.id, m) ? <Link href={`/marketing/clients/${c.slug}/leads?m=${ym}`} className="font-semibold text-orange-soft">{n(c.id, m)}</Link> : <span className="text-muted">0</span>}</td>)}
                  <td className="num"><b>{future ? '' : monthTot(m)}</b></td>
                </tr>) })}</tbody>
            <tfoot><tr className="border-t border-line"><td className="px-3.5 py-3"><b>Total</b></td>{cols.map((c) => <td key={c.id} className="num px-3.5 py-3"><b>{colTot(c.id)}</b></td>)}<td className="num px-3.5 py-3"><b>{yearTot}</b></td></tr></tfoot>
          </table></div>
          <p className="sm mt-2">Spam isn’t counted. Click a number to see those leads.</p>
        </>
      ) : <div className="panel text-center"><p className="font-semibold">No clients are tracking leads yet.</p><p className="sm mt-1">Open a client → Leads → Lead settings, and turn on lead tracking.</p></div>}
      {latest.length > 0 && (
        <section className="panel mt-4">
          <h2>Latest leads</h2>
          <table className="table"><tbody>{latest.map(({ l, name, slug }) => (
            <RowLink key={l.id} href={`/marketing/clients/${slug}/leads?m=all`}>
              <td className="whitespace-nowrap text-muted">{leadDay(l.receivedAt)}</td><td><b>{l.name || 'No name'}</b></td><td>{name}</td><td className="text-muted">{LEAD_SOURCE[l.source] ?? l.source}{l.campaign ? ` · ${l.campaign}` : ''}</td><td><LeadPill status={l.status} guess={l.spamGuess} /></td>
            </RowLink>))}</tbody></table>
        </section>
      )}
    </>
  )
}
