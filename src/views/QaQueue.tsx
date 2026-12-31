import Link from 'next/link'
import { can, type Me } from '@/lib/perm'
import { queue, team } from '@/lib/seoData'
import { flows, writersOf } from '@/lib/workflow'
import { flowOf, stepOf, ownsStep, ownerText } from '@/lib/flow'
import { QA_STAGES, addMonths, thisMonth, monthLabel, mParam, personName, when } from '@/lib/seo'
import { docsAt } from '@/lib/docflow'
import { AutoSubmit } from '@/components/Buttons'
import { ByMonth } from '@/components/QueueTable'

export type QaSP = { stage?: string; c?: string; m?: string }
// links from before QA1 existed: "qa" was Mark's check (now QA2), "final" was Jaden's (now Final QA)
const OLD: Record<string, string> = { qa: 'qa2', final: 'final_qa' }

// the SEO QA queue, on My work's QA tile (it was the Quality Assurance page): stage chips, client and month, a session
// through the ones this person checks, others' with who checks them, and work sent back to writers. QA access: View.
export async function QaQueue({ me, sp }: { me: Me; sp: QaSP }) {
  // checking takes QA: Sign off (and the QA step ticked on the person's page) and being one of the step's owners
  const signs = can(me, 'qa', 'signoff')
  const [all, fl, people, allDocs] = await Promise.all([queue(['peer_qa', 'internal_qa', 'final_qa', 'qa_failed']), flows(), team(), docsAt(['peer_qa', 'internal_qa', 'final_qa'])])
  const waiting = all.filter((r) => r.status !== 'qa_failed'), writers = await writersOf(waiting.map((r) => r.id), fl)
  const who = (id: string) => personName(people.find((p) => p.id === id)) || 'Someone'
  // null = this person can check it; otherwise who can
  const note = new Map(waiting.map((r): [string, string | null] => {
    const f = flowOf(fl, r), st = f && stepOf(f, r.status), w = writers.get(r.id) ?? null
    if (!st) return [r.id, 'Not on a workflow step']
    if (signs && ownsStep(me, st, w)) return [r.id, null]
    return [r.id, me.id === w && st.owner.rule === 'signoff_not_author' ? 'You sent it, so someone else checks it' : `For ${ownerText(st, who, w)}`]
  }))
  const inClient = (r: { clientSlug: string }) => !sp.c || r.clientSlug === sp.c
  // strategies and monthly reports in QA (src/lib/docflow.ts), for people who can open them
  const docs = allDocs.filter((d) => can(me, d.subject === 'strategy' ? 'strategy' : 'reports')).map((d) => {
    const f = flowOf(fl, d), st = f && stepOf(f, d.status)
    const note = !st ? 'Not on a workflow step' : signs && ownsStep(me, st, d.submittedBy) ? null
      : me.id === d.submittedBy && st.owner.rule === 'signoff_not_author' ? 'You sent it, so someone else checks it' : `For ${ownerText(st, who, d.submittedBy)}`
    return { ...d, note, step: st?.label ?? d.status }
  })
  const mineAt = (status: string) => [...waiting.filter((r) => r.status === status && note.get(r.id) === null && inClient(r)), ...docs.filter((d) => d.status === status && d.note === null && inClient(d))]
  const asked = OLD[sp.stage ?? ''] ?? sp.stage
  const stageOf = QA_STAGES.find(([k]) => k === asked)
  // with no stage picked: the first one with something this person can check
  const stage = asked === 'all' ? 'all' : stageOf ? stageOf[0] : QA_STAGES.find(([, , s]) => mineAt(s).length)?.[0] ?? 'all'
  const status = QA_STAGES.find(([k]) => k === stage)?.[2]
  const shown = waiting.filter((r) => !status || r.status === status)
  const byClient = shown.filter(inClient)
  // every month unless one is picked (a lot of work has no month, and My work shows all that's waiting)
  const next = mParam(addMonths(thisMonth(), 1))
  const m = /^\d{4}-\d{2}$/.test(sp.m ?? '') ? sp.m! : ''
  const rows = byClient.filter((r) => !m || r.period?.slice(0, 7) === m).map((r) => ({ ...r, note: note.get(r.id) ?? null }))
  const mine = rows.filter((r) => !r.note)
  const failed = all.filter((r) => r.status === 'qa_failed' && inClient(r))
  const months = [...new Set([...byClient.map((r) => r.period?.slice(0, 7) ?? ''), next])].filter(Boolean).sort()
  const clients = [...new Map(shown.map((r) => [r.clientSlug, r.clientName])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const link = (s: string) => { const p = new URLSearchParams({ show: 'qa', stage: s }); if (sp.c) p.set('c', sp.c); if (sp.m) p.set('m', sp.m); return `/seo/work?${p}` }
  const count = (s: string) => waiting.filter((r) => r.status === s && inClient(r)).length + docs.filter((d) => d.status === s && inClient(d)).length
  const docRows = docs.filter((d) => (!status || d.status === status) && inClient(d))
  const runQuery = status ? `run=${stage}&c=${encodeURIComponent(sp.c ?? '')}&m=${m}` : ''
  const label = QA_STAGES.find(([k]) => k === stage)?.[1]
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="chips" aria-label="Stage">
          {QA_STAGES.map(([k, l, s]) => <Link key={k} href={link(k)} aria-current={stage === k ? 'page' : undefined}>{l}<b>{count(s)}</b></Link>)}
          <Link href={link('all')} aria-current={stage === 'all' ? 'page' : undefined}>All</Link>
        </nav>
        <form method="get" action="/seo/work" className="flex gap-2">
          <input type="hidden" name="show" value="qa" />
          <input type="hidden" name="stage" value={stage} />
          <AutoSubmit>
            <span className="flex gap-2">
              <select name="c" defaultValue={sp.c ?? ''} aria-label="Client" className="w-auto"><option value="">All clients ({shown.length})</option>{clients.map(([s, n]) => <option key={s} value={s}>{n} ({shown.filter((r) => r.clientSlug === s).length})</option>)}</select>
              <select name="m" defaultValue={m || 'all'} aria-label="Month" className="w-auto"><option value="all">All months ({byClient.length})</option>{months.map((x) => <option key={x} value={x}>{monthLabel(`${x}-01`)} ({byClient.filter((r) => r.period?.slice(0, 7) === x).length})</option>)}</select>
            </span>
          </AutoSubmit>
          <noscript><button className="btn">Show</button></noscript>
        </form>
        {runQuery && mine.length > 0 && <Link href={`/seo/items/${mine[0].id}?${runQuery}`} className="btn btn-primary ml-auto">▶ Start {label} ({mine.length})</Link>}
      </div>
      {docRows.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-3">Strategies and monthly reports ({docRows.length})</h2>
          <div className="panel overflow-x-auto p-0"><table className="table">
            <thead><tr><th>Client</th><th>What</th>{!status && <th>Step</th>}<th>Sent to QA</th><th /></tr></thead>
            <tbody>{docRows.map((d) => (
              <tr key={d.id}>
                <td>{d.clientName}</td>
                <td><Link href={d.href} className="font-semibold text-orange-soft">{d.name}</Link>{d.note && <div className="sm">{d.note}</div>}</td>
                {!status && <td><span className="pill pill-orange">{d.step}</span></td>}
                <td className="sm">{d.submittedAt ? when(d.submittedAt) : '—'}</td>
                <td className="text-right"><Link href={d.href} className={`btn btn-sm ${d.note ? '' : 'btn-primary'}`}>{d.note ? 'Open' : 'Check it'}</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {status && rows.length > 0 && mine.length < rows.length && <p className="sm -mt-2 mb-4">{mine.length ? `${rows.length - mine.length} of these are for someone else.` : 'These are for someone else to check.'} You can open them to read.</p>}
      {rows.length ? <>{docRows.length > 0 && <h2 className="mb-3">Deliverables</h2>}<ByMonth rows={rows} showStage={!status || rows.some((r) => r.note)} run={runQuery} /></>
        : <p className="panel text-center text-muted">No deliverables waiting for {label ?? 'QA'}{m ? ` in ${monthLabel(`${m}-01`)}` : ''}.</p>}
      {(stage === 'qa1' || stage === 'all') && failed.length > 0 && <section className="mt-8"><h2 className="mb-3">Fixes needed: sent back to writers ({failed.length})</h2><ByMonth rows={failed} showStage={false} run="" /></section>}
    </>
  )
}
