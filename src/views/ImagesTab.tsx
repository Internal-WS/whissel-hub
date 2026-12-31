import { requirePage, can, hubPage, isSuperAdmin } from '@/lib/perm'
import { seoClient } from '@/lib/seoData'
import { loadLibrary } from '@/lib/libraryData'
import { ImageLibrary } from '@/components/library/ImageLibrary'
import { DriveImport } from '@/components/library/DriveImport'
import { driveRun } from '@/lib/driveImport'
import { LivePhotos } from '@/components/library/LivePhotos'
import { liveRun } from '@/lib/liveImagesRun'
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentImages, contentItems } from '@/db/schema'

// a client's image library, the same in the SEO Hub and the Marketing Hub. Image library: View sees it without changing it.
// Super admins also get Import from Google Drive (src/lib/driveImport.ts).
export async function ImagesTab({ slug, hub }: { slug: string; hub: 'seo' | 'marketing' }) {
  const page = hubPage(hub, 'images'), me = await requirePage(page), readOnly = !can(me, page, 'edit')
  const client = await seoClient(slug)
  const data = await loadLibrary(client.id, { team: true, meId: me.id, readOnly })
  // Photos from live pages (super admins, SEO side): this client's live deliverables with no photo
  const [live] = isSuperAdmin(me) && !readOnly && hub === 'seo' ? await db.select({
    blogs: sql<number>`count(*) filter (where ${contentItems.kind} = 'blog')::int`, all: sql<number>`count(*)::int` })
    .from(contentItems).where(sql`${contentItems.clientId} = ${client.id} and ${contentItems.kind} <> 'gbp' and ${contentItems.liveUrl} ~* '^https?://' and not exists (select 1 from ${contentImages} where ${contentImages.itemId} = ${contentItems.id})`) : [null]
  return (
    <>
      {isSuperAdmin(me) && !readOnly && <DriveImport clientId={client.id} initial={driveRun(client.id)} />}
      {isSuperAdmin(me) && !readOnly && hub === 'seo' && live && <LivePhotos fixed options={[{ id: client.id, name: client.name, ...live }]} initial={liveRun()} />}
      <ImageLibrary data={data} team readOnly={readOnly} />
    </>
  )
}
