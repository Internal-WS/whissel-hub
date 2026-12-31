import { redirect } from 'next/navigation'

// the Quality Assurance page moved into My work's QA tile; old links (bookmarks, emails) land there with their filters
export default async function QA({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams, p = new URLSearchParams({ show: 'qa' })
  for (const k of ['stage', 'c', 'm']) if (sp[k]) p.set(k, sp[k]!)
  redirect(`/seo/work?${p}`)
}
