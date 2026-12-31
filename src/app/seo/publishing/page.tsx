import { PublishingView } from '@/views/Publishing'
import { AutomationTabs } from '@/components/AutomationTabs'

export default async function Page({ searchParams }: { searchParams: Promise<{ k?: string; c?: string }> }) {
  return <><AutomationTabs at="publishing" /><PublishingView hub="seo" sp={await searchParams} /></>
}
