import { WritingView } from '@/views/Writing'

export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string; c?: string; i?: string; v?: string }> }) {
  return <WritingView sp={await searchParams} />
}
