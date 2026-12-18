import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { seoReports } from '@/db/schema'
import { portalPage } from '@/lib/portal'
import { monthLabel } from '@/lib/seo'
import { ClientLogo } from '@/components/ClientLogo'
import { PrintButton } from '@/components/PrintButton'
import { ReportView } from '@/components/ReportView'

// one monthly SEO report, once it's through QA; anything else is not found
export default async function Report({ params }: { params: Promise<{ slug: string; month: string }> }) {
  const { slug, month: m } = await params
  const ctx = await portalPage(slug, (c) => c.seo)
  if (ctx.locked) return null
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) notFound()
  const { client } = ctx, month = `${m}-01`
  const [r] = await db.select({ figures: seoReports.figures, commentary: seoReports.commentary, notes: seoReports.notes }).from(seoReports)
    .where(and(eq(seoReports.clientId, client.id), eq(seoReports.month, month), eq(seoReports.status, 'published')))
  if (!r) notFound()
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden"><Link href={`/portal/${slug}/reports`} className="btn btn-sm">All reports</Link><PrintButton /></div>
      <div className="mb-5 flex items-center gap-3"><ClientLogo client={client} size={44} /><div><h1 className="m-0">{monthLabel(month)} SEO report</h1><div className="sm">{client.name}</div></div></div>
      <ReportView figures={r.figures} commentary={r.commentary} notes={r.notes} month={month} client={client.name} />
    </>
  )
}
