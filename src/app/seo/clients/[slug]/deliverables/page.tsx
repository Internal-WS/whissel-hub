import { AllContent } from '@/views/AllContent'

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; m?: string; s?: string }> }) {
  return <AllContent hub="seo" slug={(await params).slug} sp={await searchParams} />
}
