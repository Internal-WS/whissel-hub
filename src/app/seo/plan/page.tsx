import { PlanSheet } from '@/views/PlanSheet'

export default async function Page({ searchParams }: { searchParams: Promise<{ c?: string; t?: string; q?: string; s?: string; m?: string; open?: string; done?: string }> }) {
  return <PlanSheet sp={await searchParams} />
}
