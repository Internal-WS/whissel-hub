import { CalendarView } from '@/views/Calendar'

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ m?: string; k?: string }> }) {
  return <CalendarView hub="seo" slug={(await params).slug} sp={await searchParams} />
}
