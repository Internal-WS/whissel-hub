import Link from 'next/link'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { seoReports } from '@/db/schema'
import { portalPage } from '@/lib/portal'
import { mParam, monthLabel, when } from '@/lib/seo'

// the client's monthly SEO reports: only those through QA (in the portal), newest first
export default async function Reports({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await portalPage(slug, (c) => c.seo)
  if (ctx.locked) return null
  const rows = await db.select({ id: seoReports.id, month: seoReports.month, publishedAt: seoReports.publishedAt }).from(seoReports)
    .where(and(eq(seoReports.clientId, ctx.client.id), eq(seoReports.status, 'published'))).orderBy(desc(seoReports.month))
  return (
    <>
      <h1 className="mb-5">SEO reports</h1>
      {rows.length ? (
        <ul className="m-0 grid gap-3 p-0">
          {rows.map((r) => (
            <li key={r.id} className="list-none">
              <Link href={`/portal/${slug}/reports/${mParam(r.month)}`} className="panel flex flex-wrap items-center justify-between gap-3 no-underline hover:ring-1 hover:ring-orange">
                <b className="text-lg">{monthLabel(r.month)}</b>{r.publishedAt && <span className="sm">Ready {when(r.publishedAt)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="panel text-center text-muted">Your monthly reports will show here.</p>}
    </>
  )
}
