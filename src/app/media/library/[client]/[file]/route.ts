// Serves the image library's files (src/lib/library.ts). The team sees every client's photos; a client login
// only its own client's. The files are never public.
import { getMe } from '@/lib/perm'
import { isItemId } from '@/lib/media'
import { LIBRARY_TYPES, isLibraryFile, libraryKey } from '@/lib/library'
import { serveStored } from '@/lib/serveFile'

export async function GET(_req: Request, { params }: { params: Promise<{ client: string; file: string }> }) {
  const { client, file } = await params
  const none = new Response('Not found', { status: 404 })
  if (!isItemId(client) || !isLibraryFile(file)) return none
  const me = await getMe()
  if (!me) return new Response('Sign in first', { status: 401 })
  if (!me.agencyRole && !me.memberships.some((m) => m.clientId === client)) return none
  return serveStored(libraryKey(client, file), { contentType: LIBRARY_TYPES[file.split('.').pop()!], cache: 'private, max-age=604800, immutable', inline: true })
}
