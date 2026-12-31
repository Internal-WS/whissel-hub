import { ClientTypeSheet } from '@/views/ClientTypeSheet'

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string; type: string }>; searchParams: Promise<{ q?: string; s?: string; done?: string }> }) {
  const { slug, type } = await params
  return <ClientTypeSheet slug={slug} type={type} sp={await searchParams} />
}
