import { requirePage, can, hubPage, isSuperAdmin } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { loadLibrary } from '@/lib/libraryData'
import { ImageLibrary } from '@/components/library/ImageLibrary'
import { DriveImport } from '@/components/library/DriveImport'
import { driveRun } from '@/lib/driveImport'

// a client's image library, the same in the SEO Hub and the Marketing Hub. Image library: View sees it without changing it.
// Super admins also get Import from Google Drive (src/lib/driveImport.ts).
export async function ImagesTab({ slug, hub }: { slug: string; hub: 'seo' | 'marketing' }) {
  const page = hubPage(hub, 'images'), me = await requirePage(page), readOnly = !can(me, page, 'edit')
  const client = await seoClient(slug)
  const data = await loadLibrary(client.id, { team: true, meId: me.id, readOnly })
  return (
    <>
      {isSuperAdmin(me) && !readOnly && <DriveImport clientId={client.id} initial={driveRun(client.id)} />}
      <ImageLibrary data={data} team readOnly={readOnly} />
    </>
  )
}
