// HTTP answers for the connector's sign-in addresses (src/app/oauth, src/app/.well-known): JSON, never cached, and readable
// from any site, since none of them use cookies. The documents apps read to find out how to connect live here too.
import 'server-only'
import { hubBase, mcpUrl, SCOPE } from './oauth'

const CORS = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version', 'Access-Control-Max-Age': '86400',
}
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', pragma: 'no-cache', ...CORS, ...headers } })
export const preflight = () => new Response(null, { status: 204, headers: CORS })

// a request's form fields (or JSON), at most 64 KB; null if it can't be read
export async function readParams(req: Request): Promise<URLSearchParams | null> {
  if (Number(req.headers.get('content-length') ?? 0) > 65_536) return null
  const text = await req.text().catch(() => null)
  if (text === null || text.length > 65_536) return null
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) return new URLSearchParams(text)
  try {
    const o = JSON.parse(text)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null
    return new URLSearchParams(Object.entries(o).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [k, String(v)]))
  } catch { return null }
}

// RFC 9728: what the connector at /mcp is and who signs people in for it
export const resourceMetadata = () => ({
  resource: mcpUrl(), authorization_servers: [hubBase()], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Whissel Hub',
})

// RFC 8414: how to sign in
export function serverMetadata() {
  const base = hubBase(), auth = ['none', 'client_secret_post', 'client_secret_basic']
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`, revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: auth, revocation_endpoint_auth_methods_supported: auth,
    scopes_supported: [SCOPE], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
  }
}
