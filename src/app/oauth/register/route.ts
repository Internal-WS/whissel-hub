// apps registering themselves (RFC 7591). Only apps that send people back to Claude or Grok are accepted (src/lib/oauth.ts).
import { registerClient, limiter } from '@/lib/oauth'
import { requestIp } from '@/lib/login'
import { json, preflight } from '@/lib/oauthHttp'

export const dynamic = 'force-dynamic'
const tries = limiter(20, 60 * 60_000)

export async function POST(req: Request) {
  if (!tries(requestIp(req.headers))) return json({ error: 'invalid_request', error_description: 'Too many registrations from here. Try again in an hour.' }, 429)
  if (Number(req.headers.get('content-length') ?? 0) > 16_384) return json({ error: 'invalid_client_metadata', error_description: 'Too long.' }, 413)
  let body: unknown
  try { body = JSON.parse(await req.text()) } catch { return json({ error: 'invalid_client_metadata', error_description: 'Send the app’s details as JSON.' }, 400) }
  const r = await registerClient(body)
  return json(r.json, r.status)
}
export const OPTIONS = preflight
