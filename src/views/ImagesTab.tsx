import { requireAgency } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { loadLibrary } from '@/lib/libraryData'
import { ImageLibrary } from '@/components/library/ImageLibrary'

// a client's image library, the same in the SEO Hub and the Marketing Hub
export async function ImagesTab({ slug }: { slug: string; hub: 'seo' | 'marketing' }) {
  const me = await requireAgency()
  const client = await seoClient(slug)
  const data = await loadLibrary(client.id, { team: true, meId: me.id })
  return <ImageLibrary data={data} team />
}
