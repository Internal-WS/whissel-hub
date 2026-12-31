import { PlanStrategy } from '@/views/PlanStrategy'

export default async function Page({ searchParams }: { searchParams: Promise<{ c?: string; t?: string; show?: string }> }) {
  return <PlanStrategy sp={await searchParams} />
}
