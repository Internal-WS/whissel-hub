import { WritingView } from '@/views/Writing'
import { AutomationTabs } from '@/components/AutomationTabs'

export default async function Page({ searchParams }: { searchParams: Promise<{ m?: string; c?: string; i?: string; v?: string }> }) {
  return <><AutomationTabs at="writing" /><WritingView sp={await searchParams} /></>
}
