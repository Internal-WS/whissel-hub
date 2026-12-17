import { requirePage, can, hubPage } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { loadLibrary } from '@/lib/libraryData'
import { ImageLibrary } from '@/components/library/ImageLibrary'

// a client's image library, the same in the SEO Hub and the Marketing Hub. Image library: View sees it without changing it.
export async function ImagesTab({ slug, hub }: { slug: string; hub: 'seo' | 'marketing' }) {
  const page = hubPage(hub, 'images'), me = await requirePage(page), readOnly = !can(me, page, 'edit')
  const client = await seoClient(slug)
  const data = await loadLibrary(client.id, { team: true, meId: me.id, readOnly })
  return <ImageLibrary data={data} team readOnly={readOnly} />
}
