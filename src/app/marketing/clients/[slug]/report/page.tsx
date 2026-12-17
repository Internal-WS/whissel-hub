import { ReportView } from '@/views/Report'
import { requirePage } from '@/lib/perm'

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string }> }) {
  await requirePage('marketing')
  const { slug } = await params
  return <ReportView slug={slug} month={(await searchParams).m} base={`/marketing/clients/${slug}/report`} />
}
