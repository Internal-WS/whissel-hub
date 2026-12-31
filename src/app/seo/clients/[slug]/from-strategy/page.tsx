import { FromStrategy } from '@/views/FromStrategy'

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string; t?: string; back?: string }> }) {
  return <FromStrategy slug={(await params).slug} sp={await searchParams} />
}
