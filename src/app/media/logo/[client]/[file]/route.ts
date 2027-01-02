// Serves client logos uploaded in the Agency Hub (src/lib/logo.ts). The team sees every client's; a client login only
// its own client's. Never public.
import { getMe } from '@/lib/perm'
import { isItemId } from '@/lib/media'
import { isLogoFile, logoKey } from '@/lib/logo'
import { serveStored } from '@/lib/serveFile'

export async function GET(_req: Request, { params }: { params: Promise<{ client: string; file: string }> }) {
  const { client, file } = await params
  const none = new Response('Not found', { status: 404 })
  if (!isItemId(client) || !isLogoFile(file)) return none
  const me = await getMe()
  if (!me) return new Response('Sign in first', { status: 401 })
  if (!me.agencyRole && !me.memberships.some((m) => m.clientId === client)) return none
  return serveStored(logoKey(client, file), { contentType: 'image/webp', cache: 'private, max-age=604800, immutable', inline: true })
}
