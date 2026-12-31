import { notFound } from 'next/navigation'
import { seoClient } from '@/lib/seoData'
import { KIND_PATH, PATH_KIND, typesFor } from '@/lib/seo'
import { requirePage, itemPage } from '@/lib/perm'
import { MonthSheet } from '@/views/MonthSheet'

// a client's SEO type tab (Blogs, Location pages…): the same month view as the Plan page (src/views/MonthSheet.tsx)
export async function ClientTypeSheet({ slug, type, sp }: { slug: string; type: string; sp: { q?: string; s?: string; done?: string } }) {
  const kind = PATH_KIND[type]
  if (!kind) notFound()
  const me = await requirePage(itemPage(kind))
  const client = await seoClient(slug)
  if (!typesFor(client, 'seo').some((t) => t.kind === kind)) notFound()
  return <MonthSheet me={me} client={client} kind={kind} here={`/seo/clients/${slug}/${KIND_PATH[kind]}`} sp={sp} />
}
