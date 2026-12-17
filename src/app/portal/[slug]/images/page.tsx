import { portalPage } from '@/lib/portal'
import { loadLibrary } from '@/lib/libraryData'
import { ImageLibrary } from '@/components/library/ImageLibrary'
import { can } from '@/lib/access'

// the client's photo library: they can add photos, see the library, and change or delete only their own uploads
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await portalPage(slug)
  if (ctx.locked) return null
  const data = await loadLibrary(ctx.client.id, { team: false, meId: ctx.me.id })
  const teamEdits = ctx.team && (can(ctx.me, 'images', 'edit') || can(ctx.me, 'marketing', 'edit'))
  return (
    <>
      <h1 className="mb-2">Images</h1>
      <p className="sm mb-5">Add photos of your team, space and work for us to use on your pages and posts. Drag them onto this page or use “+ Add photos”.</p>
      <ImageLibrary data={{ ...data, photos: data.photos.map((p) => ({ ...p, mine: teamEdits || (!ctx.team && p.mine) })) }} team={false} readOnly={ctx.team && !teamEdits} />
    </>
  )
}
