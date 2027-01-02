import Link from 'next/link'
import { ClientLogo } from './ClientLogo'
import { shortUrl } from '@/lib/format'

type Row = { id: string; slug: string; name: string; website: string | null; logoUrl: string | null; state: 'active' | 'paused' | 'lost'; stateChangedAt: Date | null }

const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'short', year: 'numeric' })

// paused and lost clients: off the main pages, still one click away (folded under the page)
export function InactiveClients({ list, href, hint }: { list: Row[]; href: (slug: string) => string; hint: string }) {
  if (!list.length) return null
  return (
    <details className="panel mt-4 p-0 [&[open]>summary]:border-b [&[open]>summary]:border-line">
      <summary className="flex cursor-pointer items-center gap-3 px-5 py-3.5"><b>Paused and lost clients</b><span className="pill">{list.length}</span><span className="sm ml-auto">{hint}</span></summary>
      <ul className="grid gap-1 p-2">{list.map((c) => (
        <li key={c.id}><Link href={href(c.slug)} className="flex items-center gap-3 rounded-lg px-3 py-2 no-underline hover:bg-panel-2">
          <ClientLogo client={c} size={28} /><b className="truncate">{c.name}</b>{c.website && <span className="text-xs text-muted">{shortUrl(c.website)}</span>}
          <span className="ml-auto flex items-center gap-2 text-[13px] text-muted">
            <span className="pill">{c.state === 'lost' ? 'Lost' : 'Paused'}</span>{c.stateChangedAt && <span>since {day(c.stateChangedAt)}</span>}
          </span>
        </Link></li>))}</ul>
    </details>
  )
}
