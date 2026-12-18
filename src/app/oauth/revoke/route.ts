// apps giving a token back when someone removes the connector (RFC 7009): that connection ends
import { revokeRequest, limiter } from '@/lib/oauth'
import { requestIp } from '@/lib/login'
import { json, preflight, readParams } from '@/lib/oauthHttp'

export const dynamic = 'force-dynamic'
const tries = limiter(120, 15 * 60_000)

export async function POST(req: Request) {
  if (!tries(requestIp(req.headers))) return json({ error: 'invalid_request', error_description: 'Too many tries from here. Wait a few minutes.' }, 429)
  const p = await readParams(req)
  if (!p) return json({ error: 'invalid_request', error_description: 'Send the fields as a form.' }, 400)
  const r = await revokeRequest(p, req.headers.get('authorization'))
  return json(r.json, r.status, r.status === 401 ? { 'WWW-Authenticate': 'Basic realm="Whissel Hub"' } : {})
}
export const OPTIONS = preflight
