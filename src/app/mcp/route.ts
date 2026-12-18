// The hub's connector for Claude and Grok (docs/connector.md): one MCP endpoint (Streamable HTTP, plain JSON replies, no
// sessions). Every request carries an access token from the hub's own sign-in (src/lib/oauth.ts) and works as that person;
// the tools and their checks are in src/lib/connector.ts. Cookies are never used here.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { ON_THIS_COMPUTER, appOf, callerOf, hubBase } from '@/lib/oauth'
import { hubServer } from '@/lib/connector'

export const dynamic = 'force-dynamic'
const METHODS = 'POST, OPTIONS', MAX_BODY = 4_000_000

// browsers say which site a request comes from: only the hub itself, Claude and Grok (apps that aren't browsers send none)
function originOk(origin: string | null) {
  if (!origin) return true
  try {
    const u = new URL(origin)
    if (u.origin === new URL(hubBase()).origin) return true
    const app = appOf(u.hostname)
    return u.protocol === 'https:' && !!app && app !== ON_THIS_COMPUTER
  } catch { return false }
}
const cors = (origin: string | null): Record<string, string> => (origin ? {
  'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': METHODS,
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id', 'Access-Control-Max-Age': '86400',
} : {})

// no token, or one that no longer works: where to find out how to sign in (RFC 9728)
function unauthorized(hadToken: boolean, headers: Record<string, string>) {
  const challenge = `Bearer resource_metadata="${hubBase()}/.well-known/oauth-protected-resource/mcp", scope="hub"${hadToken ? ', error="invalid_token"' : ''}`
  return new Response(JSON.stringify({ error: hadToken ? 'invalid_token' : 'unauthorized', error_description: 'Connect the hub in Claude or Grok and sign in.' }),
    { status: 401, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'WWW-Authenticate': challenge, ...headers } })
}

async function handle(req: Request) {
  const origin = req.headers.get('origin')
  if (!originOk(origin)) {
    console.warn(`[connector] refused a request from the site ${origin?.slice(0, 200)}`)
    return new Response('This site can’t use the hub’s connector.', { status: 403 })
  }
  const extra = cors(origin), auth = req.headers.get('authorization')
  const caller = await callerOf(auth)
  if (!caller) return unauthorized(!!auth, extra)
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: METHODS, ...extra } })
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return new Response('Too large', { status: 413, headers: extra })
  const body = await req.text()
  if (body.length > MAX_BODY) return new Response('Too large', { status: 413, headers: extra })
  // the replies are always plain JSON, so a client that only says it accepts JSON is served too
  const headers = new Headers(req.headers)
  headers.set('accept', 'application/json, text/event-stream')
  headers.delete('authorization')
  const server = hubServer(caller.me, caller.connection.app)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const res = await transport.handleRequest(new Request(req.url, { method: 'POST', headers, body }), {
      authInfo: { token: '', clientId: caller.connection.clientId, scopes: ['hub'], expiresAt: Math.floor(caller.connection.accessExpiresAt.getTime() / 1000) },
    })
    const out = new Headers(res.headers)
    for (const [k, v] of Object.entries(extra)) out.set(k, v)
    out.set('cache-control', 'no-store')
    return new Response(res.body, { status: res.status, headers: out })
  } finally {
    await server.close().catch(() => {})
  }
}

export const POST = handle
export const GET = handle
export const DELETE = handle
export function OPTIONS(req: Request) {
  const origin = req.headers.get('origin')
  return originOk(origin) ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 })
}
