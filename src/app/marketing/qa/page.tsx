import Link from 'next/link'
import { requirePage } from '@/lib/perm'
import { queue } from '@/lib/seoData'
import { MQA, MQA_NAME, addMonths, thisMonth, monthLabel, mParam } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { AutoSubmit } from '@/components/Buttons'
import { ByMonth } from '@/components/QueueTable'

// Diego's queue: marketing deliverables waiting for their one internal check
export default async function MarketingQA({ searchParams }: { searchParams: Promise<{ c?: string; m?: string }> }) {
  const me = await requirePage('marketing'), sp = await searchParams
  const all = await queue(['internal_qa', 'qa_failed'], 'marketing')
  const waiting = all.filter((r) => r.status === 'internal_qa'), byClient = waiting.filter((r) => !sp.c || r.clientSlug === sp.c)
  const next = mParam(addMonths(thisMonth(), 1))
  const due = byClient.map((r) => r.period?.slice(0, 7)).filter((x): x is string => !!x && x <= next).sort()[0]
  const m = sp.m === 'all' ? '' : /^\d{4}-\d{2}$/.test(sp.m ?? '') ? sp.m! : due ?? next
  const rows = byClient.filter((r) => !m || r.period?.slice(0, 7) === m)
  const failed = all.filter((r) => r.status === 'qa_failed' && (!sp.c || r.clientSlug === sp.c))
  const months = [...new Set([...byClient.map((r) => r.period?.slice(0, 7) ?? ''), next])].filter(Boolean).sort()
  const clients = [...new Map(waiting.map((r) => [r.clientSlug, r.clientName])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const runQuery = `run=qa&c=${encodeURIComponent(sp.c ?? '')}&m=${m}`
  return (
    <>
      <PageHead title={`${MQA_NAME} - Quality Assurance`}>
        <form method="get"><AutoSubmit><span className="flex gap-2">
          <select name="c" defaultValue={sp.c ?? ''} aria-label="Client" className="w-auto"><option value="">All clients ({waiting.length})</option>{clients.map(([s, n]) => <option key={s} value={s}>{n} ({waiting.filter((r) => r.clientSlug === s).length})</option>)}</select>
          <select name="m" defaultValue={m || 'all'} aria-label="Month" className="w-auto"><option value="all">All months ({byClient.length})</option>{months.map((x) => <option key={x} value={x}>{monthLabel(`${x}-01`)} ({byClient.filter((r) => r.period?.slice(0, 7) === x).length})</option>)}</select>
        </span></AutoSubmit></form>
        {me.marketingReviewer && rows.length > 0 && <Link href={`/marketing/items/${rows[0].id}?${runQuery}`} className="btn btn-primary">▶ Start ({rows.length})</Link>}
      </PageHead>
      {!me.marketingReviewer && <p className="sm -mt-2 mb-4">{MQA_NAME} checks marketing deliverables before they go to the client. You can open them; only {MQA_NAME} can pass or send back.</p>}
      {rows.length ? <ByMonth rows={rows} showStage={false} run={me.marketingReviewer ? runQuery : ''} />
        : <p className="panel text-center text-muted">Nothing waiting for {MQA}{m ? ` in ${monthLabel(`${m}-01`)}` : ''}.</p>}
      {failed.length > 0 && <section className="mt-8"><h2 className="mb-3">Sent back ({failed.length})</h2><ByMonth rows={failed} showStage={false} run="" /></section>}
    </>
  )
}
