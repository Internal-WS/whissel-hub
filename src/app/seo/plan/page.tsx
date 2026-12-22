import { PlanOverview } from '@/views/PlanOverview'

export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string; c?: string; s?: string }> }) {
  return <PlanOverview sp={await searchParams} />
}
