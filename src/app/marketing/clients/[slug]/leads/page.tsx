import Link from 'next/link'
import { and, desc, eq, gte, lt, lte } from 'drizzle-orm'
import { db } from '@/db'
import { adMetricsDaily, leads } from '@/db/schema'
import { requirePage, can } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { money } from '@/lib/format'
import { LEAD_SOURCE, LEAD_STATUS, MONTHS, leadDay, monthRange } from '@/lib/leads'
import { thisMonth, torontoDay } from '@/lib/seo'
import { AutoSubmit, Submit } from '@/components/Buttons'
import { addLead, setLeadStatus, leadSpam, leadNote, saveLeadSettings, newLeadKey } from '@/actions/leads'

export default async function ClientLeads({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string; s?: string }> }) {
  const { slug } = await params, sp = await searchParams
  const me = await requirePage('marketing')
  const client = await seoClient(slug)
  const now = thisMonth().slice(0, 7), m = sp.m === 'all' ? 'all' : /^\d{4}-\d{2}$/.test(sp.m ?? '') ? sp.m! : now
  const st = LEAD_STATUS.some(([k]) => k === sp.s) || sp.s === 'guess' ? sp.s! : ''
  const range = m === 'all' ? null : monthRange(m)
  const all = await db.select().from(leads).where(and(eq(leads.clientId, client.id), range ? gte(leads.receivedAt, range[0]) : undefined, range ? lt(leads.receivedAt, range[1]) : undefined)).orderBy(desc(leads.receivedAt))
  const real = all.filter((l) => l.status !== 'spam')
  const match = (k: string) => (l: (typeof all)[number]) => (k === 'guess' ? l.spamGuess && l.status === 'new' : k ? l.status === k : l.status !== 'spam')
  const list = all.filter(match(st)), cnt = (k: string) => all.filter(match(k)).length
  let spend: number | null = null
  if (m !== 'all') { const last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()
    const sp2 = await db.select({ spend: adMetricsDaily.spend }).from(adMetricsDaily).where(and(eq(adMetricsDaily.clientId, client.id), gte(adMetricsDaily.day, `${m}-01`), lte(adMetricsDaily.day, `${m}-${last}`)))
    if (sp2.length) spend = sp2.reduce((a, r) => a + r.spend, 0) }
  const base = `/marketing/clients/${slug}/leads`
  const link = (o: Record<string, string>) => { const q = new URLSearchParams({ ...(m !== now ? { m } : {}), ...(st ? { s: st } : {}), ...o }); for (const [k, v] of [...q]) if (!v || (k === 'm' && v === now)) q.delete(k); return `${base}${q.size ? `?${q}` : ''}` }
  const here = link({})
  const shift = (d: number) => { const x = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}` }
  const label = m === 'all' ? 'All time' : `${MONTHS[+m.slice(5) - 1].slice(0, 3)} ${m.slice(0, 4)}`
  const bySrc = Object.entries(real.reduce<Record<string, number>>((o, l) => ((o[l.source] = (o[l.source] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1])
  const intake = `${process.env.AUTH_URL ?? ''}/api/leads?c=${slug}`
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="mstep" aria-label="Month">
          {m === 'all' ? <Link className="today" href={link({ m: now })}>This month</Link> : <Link href={link({ m: shift(-1) })} aria-label="Previous month">←</Link>}
          <span className="mlabel">{label}</span>
          {m !== 'all' && (m < now ? <Link href={link({ m: shift(1) })} aria-label="Next month">→</Link> : <span className="w-9" />)}
          {m !== 'all' && <Link className="today" href={link({ m: 'all' })}>All time</Link>}
        </nav>
        <div className="flex gap-2"><Link href={`${base}/import`} className="btn btn-sm">Import from sheet</Link><a href={`${base}/csv`} className="btn btn-sm">Download CSV</a></div>
      </div>
      <div className="stats grid-cols-2 lg:grid-cols-4">
        <div className="stat"><span>Leads{m === 'all' ? '' : ` · ${MONTHS[+m.slice(5) - 1]}`}</span><b>{real.length}</b><small>{bySrc.map(([k, v]) => `${v} ${(LEAD_SOURCE[k] ?? k).toLowerCase()}`).join(' · ') || 'Spam left out'}</small></div>
        <div className="stat"><span>Not contacted yet</span><b>{cnt('new') - cnt('guess')}</b><small>{cnt('guess') ? `+ ${cnt('guess')} that look like spam` : 'Status “New”'}</small></div>
        <div className="stat"><span>Booked or won</span><b>{cnt('booked') + cnt('won')}</b><small>{cnt('won')} won</small></div>
        <div className="stat"><span>Cost per lead</span><b>{spend != null && real.length ? money(spend / real.length) : '—'}</b><small>{spend != null ? `${money(spend)} ad spend` : m === 'all' ? 'Pick a month' : 'No ad spend this month'}</small></div>
      </div>
      <nav className="chips mb-4" aria-label="Status">{[['', 'All leads'] as const, ...LEAD_STATUS, ...(cnt('guess') ? [['guess', 'Looks like spam'] as const] : [])].map(([k, l]) => <Link key={k} href={link({ s: k })} aria-current={st === k ? 'page' : undefined}>{l}<b>{cnt(k)}</b></Link>)}</nav>
      {list.length ? (
        <div className="panel overflow-x-auto p-1.5"><table className="table">
          <thead><tr><th>Date</th><th>Name and contact</th><th>Source</th><th>Details</th><th>Status</th></tr></thead>
          <tbody>{list.map((l) => { const fields = Object.entries(l.fields).filter(([, v]) => v), guess = l.spamGuess && l.status === 'new'
            return (
              <tr key={l.id} className={guess ? 'bg-amber-bg/40' : ''}>
                <td className="whitespace-nowrap align-top text-muted">{leadDay(l.receivedAt)}</td>
                <td className="align-top"><b>{l.name || 'No name'}</b><div className="grid text-[13px]">{l.email && <a href={`mailto:${l.email}`} className="text-orange-soft">{l.email}</a>}{l.phone && <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`} className="text-orange-soft">{l.phone}</a>}</div></td>
                <td className="align-top text-[13px] text-muted">{LEAD_SOURCE[l.source] ?? l.source}{l.campaign && <div>{l.campaign}</div>}</td>
                <td className="max-w-md align-top text-[13px]">
                  {fields.length > 0 && <div className="flex flex-wrap gap-x-3 gap-y-0.5">{fields.map(([k, v]) => <span key={k}><em className="text-muted not-italic">{k}:</em> {String(v).slice(0, 120)}</span>)}</div>}
                  {l.message && (l.message.length > 160 ? <details><summary className="cursor-pointer">{l.message.slice(0, 150)}…</summary><p className="whitespace-pre-line">{l.message}</p></details> : <p>{l.message}</p>)}
                  {!fields.length && !l.message && <span className="text-muted">—</span>}
                  {l.notes && <p className="mt-1 text-amber">Note: {l.notes}</p>}
                </td>
                <td className="align-top">
                  <form action={setLeadStatus.bind(null, l.id, here)}><AutoSubmit><select name="status" defaultValue={l.status} aria-label={`Status of ${l.name || 'lead'}`} className="w-36">{LEAD_STATUS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></AutoSubmit></form>
                  {guess && <div className="mt-1.5 flex gap-1"><form action={leadSpam.bind(null, l.id, true, here)}><Submit className="btn btn-sm btn-ghost min-h-7 px-2 text-xs">It’s spam</Submit></form><form action={leadSpam.bind(null, l.id, false, here)}><Submit className="btn btn-sm btn-ghost min-h-7 px-2 text-xs">Real lead</Submit></form></div>}
                  <details className="mt-1.5"><summary className="cursor-pointer text-xs text-orange-soft">{l.notes ? 'Edit note' : 'Add note'}</summary>
                    <form action={leadNote.bind(null, l.id, here)} className="mt-1.5 grid gap-1.5"><textarea name="notes" rows={2} defaultValue={l.notes ?? ''} placeholder="Team only: the client never sees this" /><Submit className="btn btn-sm">Save note</Submit></form></details>
                </td>
              </tr>) })}</tbody>
        </table></div>
      ) : <div className="panel text-center"><p className="font-semibold">{all.length ? 'No leads with this status.' : m === 'all' ? 'No leads yet.' : `No leads in ${MONTHS[+m.slice(5) - 1]}.`}</p>{!all.length && <p className="sm mt-1">Add one below, import your sheet, or connect their forms in Lead settings.</p>}</div>}
      <details className="panel mt-4">
        <summary className="cursor-pointer"><b>+ Add a lead</b> <span className="sm">a phone call, walk-in or email</span></summary>
        <form action={addLead.bind(null, client.id)} className="mt-4 grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <label>Name<input name="name" maxLength={200} /></label><label>Phone<input name="phone" maxLength={60} inputMode="tel" /></label><label>Email<input name="email" type="email" maxLength={200} /></label>
            <label>Came from<select name="source" defaultValue="call">{Object.entries(LEAD_SOURCE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Campaign<input name="campaign" maxLength={200} placeholder="Optional" /></label><label>Date<input type="date" name="day" defaultValue={torontoDay()} /></label>
          </div>
          <label>What they asked<textarea name="message" rows={2} /></label>
          <div><Submit className="btn btn-primary btn-sm">Add lead</Submit></div>
        </form>
      </details>
      {can(me, 'clients', 'edit') && (
        <details className="panel mt-4">
          <summary className="cursor-pointer"><b>Lead settings</b> <span className="sm">how leads get in, and who sees them</span></summary>
          <form action={saveLeadSettings.bind(null, client.id)} className="mt-4 grid gap-3">
            <label className="chk"><input type="checkbox" name="leadsEnabled" defaultChecked={client.leadsEnabled} />Track leads for {client.name} (shows the Leads tab)</label>
            <label className="chk"><input type="checkbox" name="leadsInPortal" defaultChecked={client.leadsInPortal} />Show their leads in the client portal (spam is never shown)</label>
            <label>Facebook Page ID for Meta lead ads<input name="metaPageId" defaultValue={client.metaPageId ?? ''} inputMode="numeric" placeholder="e.g. 104523456789012" /><span className="sm font-normal">Meta lead ads arrive by themselves once the lead webhook is set up for this Page.</span></label>
            <div><Submit className="btn btn-sm">Save settings</Submit></div>
          </form>
          <div className="mt-5 border-t border-line pt-4">
            <b>Website forms and Zapier</b>
            {client.leadKey ? (
              <>
                <p className="sm mt-1">Send form entries to this address (POST). Fields called name, email, phone and message are read; anything else is kept as extra details.</p>
                <code className="mt-2 block rounded-md bg-[#1b1b1b] px-3 py-2 text-xs break-all">{intake}&amp;k={client.leadKey}</code>
                <form action={newLeadKey.bind(null, client.id)} className="mt-2"><Submit className="btn btn-sm btn-ghost" confirm="Make a new key? Forms using the old address stop sending leads until you update them.">Make a new key (the old one stops working)</Submit></form>
              </>
            ) : <><p className="sm mt-1">Create a private address that forms can send leads to.</p><form action={newLeadKey.bind(null, client.id)} className="mt-2"><Submit className="btn btn-sm">Create lead address</Submit></form></>}
          </div>
        </details>
      )}
    </>
  )
}
