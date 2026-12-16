// Sends a stored file to someone the route has already checked may see it: the bytes themselves (files on the server's
// disk, or S3_SERVE=proxy), or a redirect to a private S3 link that works for 15 minutes.
import 'server-only'
import { storage } from './storage'

type Opts = { contentType: string; cache: string; inline: boolean; downloadName?: string }

export async function serveStored(key: string, opts: Opts) {
  const disposition = `${opts.inline ? 'inline' : 'attachment'}${opts.downloadName ? `; filename*=UTF-8''${encodeURIComponent(opts.downloadName)}` : ''}`
  const url = await storage().signedUrl(key, { contentType: opts.contentType, inline: opts.inline, downloadName: opts.downloadName })
  if (url) return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'private, max-age=300', 'referrer-policy': 'no-referrer' } })
  const bytes = await storage().get(key)
  if (!bytes) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': opts.contentType, 'content-disposition': disposition, 'cache-control': opts.cache,
      'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  })
}
