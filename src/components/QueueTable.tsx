import Link from 'next/link'
import type { QueueRow } from '@/lib/seoData'
import { STATUS_PILL, monthLabel, itemName, itemHref, statusLabel, typeOne, cap } from '@/lib/seo'
import { ClientLogo } from './ClientLogo'
import { RowLink } from './Buttons'

// a QA queue: one box per month, rows grouped by client. A row with a note is one this person can't check (it opens
// without the session).
export function ByMonth({ rows, showStage, run }: { rows: (QueueRow & { note?: string | null })[]; showStage: boolean; run: string }) {
  const months = [...new Set(rows.map((r) => r.period ?? ''))].sort((a, b) => (a || '9999').localeCompare(b || '9999'))
  return (
    <div className="grid gap-4">
      {months.map((p) => { const list = rows.filter((r) => (r.period ?? '') === p)
        return (
          <section key={p} className="panel p-0">
            <div className="flex items-center gap-3 border-b border-line px-5 py-3"><b className="font-display text-[22px] font-normal">{p ? monthLabel(p) : 'No month'}</b><span className="pill">{list.length}</span></div>
            <div className="overflow-x-auto p-1.5"><table className="table">
              <thead><tr><th>Deliverable</th><th>Client</th>{showStage && <th>Stage</th>}</tr></thead>
              <tbody>{list.map((r, n) => { const href = `${itemHref(r)}${run && !r.note ? `?${run}` : ''}`, first = n === 0 || list[n - 1].clientSlug !== r.clientSlug
                return (
                  <RowLink key={r.id} href={href} className={first && n ? '[&>td]:border-t-2 [&>td]:border-t-line' : ''}>
                    <td><div className="flex items-center gap-3"><ClientLogo client={{ name: r.clientName, logoUrl: r.logoUrl, website: r.website }} size={30} /><div className="grid"><Link href={href} className="font-semibold no-underline hover:underline">{itemName(r)}</Link><span className="text-xs text-muted">{cap(typeOne({ contentTypes: r.contentTypes }, r.kind))}{r.title && r.title !== r.keyword && r.kind !== 'gbp' ? ` · ${r.title}` : ''}</span></div></div></td>
                    <td className="whitespace-nowrap text-muted">{r.clientName}</td>
                    {showStage && <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{statusLabel(r.status, r.kind)}</span>{r.note && <div className="mt-1 text-xs text-muted">{r.note}</div>}</td>}
                  </RowLink>) })}</tbody>
            </table></div>
          </section>
        ) })}
    </div>
  )
}
