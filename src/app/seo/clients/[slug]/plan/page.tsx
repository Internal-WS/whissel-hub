import { redirect } from 'next/navigation'

// a client's plan is the Plan page with that client chosen
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/seo/plan?c=${encodeURIComponent((await params).slug)}`)
}
