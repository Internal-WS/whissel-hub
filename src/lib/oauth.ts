// The hub's own sign-in for apps (OAuth 2.1), used by the connector for Claude and Grok (docs/connector.md).
// - Apps register themselves (dynamic client registration) or point at a client ID metadata document. Only apps that send
//   people back to Claude's or Grok's own addresses are accepted (more with CONNECTOR_REDIRECT_HOSTS on the server), and an
//   app's name comes from that address, never from what the app calls itself.
// - The person signs in on the hub's own page and presses Allow (src/app/oauth/authorize); the app then swaps the one-time
//   code for tokens with PKCE (src/app/oauth/token). Passwords never reach the app.
// - Access tokens last an hour. Refresh tokens last 30 days from their last use and change every time; one that was replaced
//   and comes back ends the connection. Codes, tokens and secrets are stored only as SHA-256 hashes.
// - A connection ends when the person or a super admin disconnects it, when they're signed out everywhere or their password
//   is reset (users.session_version), when their login is turned off, or when they lose the connector on Page access.
import 'server-only'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm'
import { db } from '@/db'
import { appConnections, oauthClients, oauthCodes, users } from '@/db/schema'
import { can, meById, type Me } from './perm'
import { audit } from './audit'

export type OAuthClient = typeof oauthClients.$inferSelect
export type Connection = typeof appConnections.$inferSelect

// the hub's public address (AUTH_URL) and the connector's address on it
export const hubBase = () => (process.env.AUTH_URL || 'http://localhost:3000').replace(/\/+$/, '')
export const mcpUrl = () => `${hubBase()}/mcp`
export const SCOPE = 'hub'
const ACCESS_SECONDS = 3600, REFRESH_DAYS = 30, CODE_SECONDS = 300, DAY = 864e5

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const newToken = (prefix: string) => `${prefix}_${randomBytes(32).toString('base64url')}`
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

// ───────────────────────────── which apps may connect
const KNOWN: [string, string][] = [['claude.ai', 'Claude'], ['claude.com', 'Claude'], ['anthropic.com', 'Claude'], ['grok.com', 'Grok'], ['x.ai', 'Grok']]
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
export const ON_THIS_COMPUTER = 'An app on this computer'
const extraHosts = () => (process.env.CONNECTOR_REDIRECT_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase().replace(/^\.+/, '')).filter(Boolean)
const under = (host: string, base: string) => host === base || host.endsWith(`.${base}`)

// the app a redirect host belongs to (null = not one the hub accepts)
export function appOf(host: string): string | null {
  const h = host.toLowerCase()
  if (LOOPBACK.has(h)) return ON_THIS_COMPUTER
  const known = KNOWN.find(([base]) => under(h, base))
  if (known) return known[1]
  return extraHosts().some((base) => under(h, base)) ? h : null
}

// why a redirect address can't be used (null = it can)
export function redirectProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return 'isn’t a web address'
  let u: URL
  try { u = new URL(raw) } catch { return 'isn’t a web address' }
  if (u.hash || u.username || u.password) return 'can’t have a # part or a username'
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.has(u.hostname))) return 'must start with https://'
  if (!appOf(u.hostname)) return `goes to ${u.hostname}, which isn’t an app the hub accepts (CONNECTOR_REDIRECT_HOSTS on the server adds one)`
  return null
}
const hostOf = (uri: string) => { try { return new URL(uri).host } catch { return uri } }
const loopback = (uri: string) => { try { return LOOPBACK.has(new URL(uri).hostname) } catch { return false } }
// all of an app's redirect addresses must belong to one app; its name
const oneApp = (uris: string[]) => { const apps = new Set(uris.map((u) => appOf(new URL(u).hostname))); return apps.size === 1 ? [...apps][0] : null }

// tries per address, counted in memory (the hub runs as one process), as on the sign-in page
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>()
  return (key: string) => {
    const now = Date.now()
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k)
    if (hits.size > 10_000) hits.clear()
    const e = hits.get(key)
    if (!e || e.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return true }
    return ++e.n <= max
  }
}

// ───────────────────────────── apps registering
type Reply = { status: number; json: Record<string, unknown> }
const failure = (status: number, error: string, description: string): Reply => ({ status, json: { error, error_description: description } })
const AUTH_METHODS = ['none', 'client_secret_post', 'client_secret_basic']

// dynamic client registration (RFC 7591)
export async function registerClient(body: unknown): Promise<Reply> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return failure(400, 'invalid_client_metadata', 'Send the app’s details as JSON.')
  const b = body as Record<string, unknown>
  const uris = b.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) return failure(400, 'invalid_redirect_uri', 'Give one to ten redirect_uris.')
  for (const u of uris) {
    const p = redirectProblem(u)
    if (p) {
      console.warn(`[connector] refused an app registering with the redirect ${String(u).slice(0, 200)}`)
      return failure(400, 'invalid_redirect_uri', `The redirect address ${String(u).slice(0, 200)} ${p}.`)
    }
  }
  const app = oneApp(uris as string[])
  if (!app) return failure(400, 'invalid_redirect_uri', 'All the redirect addresses must belong to the same app.')
  const method = b.token_endpoint_auth_method ?? 'client_secret_basic'
  if (typeof method !== 'string' || !AUTH_METHODS.includes(method)) return failure(400, 'invalid_client_metadata', 'token_endpoint_auth_method must be none, client_secret_post or client_secret_basic.')
  const grants = b.grant_types ?? ['authorization_code']
  if (!Array.isArray(grants) || !grants.includes('authorization_code') || grants.some((g) => g !== 'authorization_code' && g !== 'refresh_token')) return failure(400, 'invalid_client_metadata', 'grant_types can be authorization_code and refresh_token.')
  const types = b.response_types ?? ['code']
  if (!Array.isArray(types) || types.length !== 1 || types[0] !== 'code') return failure(400, 'invalid_client_metadata', 'response_types must be code.')
  const name = typeof b.client_name === 'string' ? b.client_name.trim().slice(0, 120) || null : null
  const id = `whcl_${randomBytes(18).toString('base64url')}`, secret = method === 'none' ? null : newToken('whcs')
  // apps that registered a week ago and were never used
  await db.delete(oauthClients).where(and(eq(oauthClients.kind, 'registered'), isNull(oauthClients.lastUsedAt), lt(oauthClients.createdAt, new Date(Date.now() - 7 * DAY))))
  await db.insert(oauthClients).values({ id, kind: 'registered', name, app, redirectUris: uris as string[], authMethod: method, secretHash: secret ? sha256(secret) : null })
  return {
    status: 201,
    json: {
      client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), ...(name ? { client_name: name } : {}), redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    },
  }
}

async function readCapped(r: Response, max: number) {
  const reader = r.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) { await reader.cancel(); return null }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

// a client ID metadata document: the client_id is an https address the app publishes its details at. Only read from
// hosts the hub accepts, over https, without following redirects, small and quickly; kept for a day.
async function metadataClient(id: string): Promise<OAuthClient | null> {
  let u: URL
  try { u = new URL(id) } catch { return null }
  if (u.protocol !== 'https:' || u.pathname === '/' || u.hash || u.username || u.password || u.port) return null
  const host = appOf(u.hostname)
  if (!host || host === ON_THIS_COMPUTER) return null
  const cached = await db.query.oauthClients.findFirst({ where: eq(oauthClients.id, id) })
  if (cached && cached.fetchedAt && Date.now() - cached.fetchedAt.getTime() < DAY) return cached
  let doc: Record<string, unknown>
  try {
    const r = await fetch(id, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' }, cache: 'no-store' })
    const text = r.ok ? await readCapped(r, 64 * 1024) : null
    if (text === null) return cached ?? null
    doc = JSON.parse(text)
  } catch { return cached ?? null }
  if (!doc || typeof doc !== 'object' || doc.client_id !== id) return null
  const uris = doc.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || uris.some((x) => redirectProblem(x))) return null
  const app = oneApp(uris as string[])
  if (!app) return null
  const name = typeof doc.client_name === 'string' ? doc.client_name.trim().slice(0, 120) || null : null
  const set = { name, app, redirectUris: uris as string[], fetchedAt: new Date() }
  await db.insert(oauthClients).values({ id, kind: 'metadata', authMethod: 'none', ...set }).onConflictDoUpdate({ target: oauthClients.id, set })
  return (await db.query.oauthClients.findFirst({ where: eq(oauthClients.id, id) })) ?? null
}

export async function findClient(id: unknown): Promise<OAuthClient | null> {
  if (typeof id !== 'string' || !id || id.length > 500) return null
  if (id.startsWith('https://')) return metadataClient(id)
  return (await db.query.oauthClients.findFirst({ where: and(eq(oauthClients.id, id), eq(oauthClients.kind, 'registered')) })) ?? null
}

// ───────────────────────────── the Allow page
export type AuthRequest = { client: OAuthClient; redirectUri: string; state: string | null; codeChallenge: string; resource: string; host: string; loopback: boolean }
export type AuthCheck = { ok: true; req: AuthRequest } | { ok: false; redirect: string } | { ok: false; page: string }
export const AUTH_PARAMS = ['response_type', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource'] as const
const PKCE = /^[A-Za-z0-9._~-]{43,128}$/
const sameResource = (r: string) => { const v = r.replace(/\/+$/, ''); return v === mcpUrl() || v === hubBase() }

export function withParams(uri: string, params: Record<string, string>) {
  const u = new URL(uri)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  return u.toString()
}

// an authorization request, checked. Until the app and its redirect address are known to be right, problems are shown on
// the hub's page (never sent anywhere); after that they go back to the app, as OAuth says.
export async function checkAuthorize(get: (k: string) => string | null): Promise<AuthCheck> {
  const client = await findClient(get('client_id'))
  if (!client) return { ok: false, page: 'The hub doesn’t know this app. Remove the hub’s connector in Claude or Grok, add it again, and connect.' }
  const asked = get('redirect_uri')
  const redirectUri = asked ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null)
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { ok: false, page: 'This app asked to send you to an address it didn’t register. Start again from Claude or Grok.' }
  const state = get('state')
  if (state && state.length > 2000) return { ok: false, page: 'This link is too long. Start again from Claude or Grok.' }
  const back = (error: string, description: string) => ({ ok: false as const, redirect: withParams(redirectUri, { error, error_description: description, ...(state ? { state } : {}), iss: hubBase() }) })
  if (get('response_type') !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported.')
  const challenge = get('code_challenge')
  if (!challenge || get('code_challenge_method') !== 'S256' || !PKCE.test(challenge)) return back('invalid_request', 'PKCE with code_challenge_method=S256 is required.')
  const resource = get('resource')
  if (resource && !sameResource(resource)) return back('invalid_target', `This hub’s resource is ${mcpUrl()}.`)
  return { ok: true, req: { client, redirectUri, state, codeChallenge: challenge, resource: mcpUrl(), host: hostOf(redirectUri), loopback: loopback(redirectUri) } }
}

// why this person can't connect an app (null = they can)
export function connectProblem(me: Me | null): string | null {
  if (!me) return 'Sign in first.'
  if (me.viewAs) return 'You’re viewing the hub as someone else. Switch back to your own login, then start again from Claude or Grok.'
  if (me.mustChangePassword) return 'Choose your own password first (on Your account), then start again from Claude or Grok.'
  if (!me.agencyRole) return 'Only the Whissel team can connect apps to the hub.'
  if (!can(me, 'connector', 'view')) return 'Your login can’t use the Claude and Grok connector yet. Ask a super admin to turn it on in your Page access.'
  return null
}

// the Allow page's form carries a token tied to the person, the app and this request, good for 15 minutes
const secret = () => { const s = process.env.AUTH_SECRET; if (!s) throw new Error('AUTH_SECRET is not set'); return s }
const consentMac = (me: Me, r: AuthRequest, ts: string) =>
  createHmac('sha256', secret()).update(['consent', me.id, me.sessionVersion, r.client.id, r.redirectUri, r.codeChallenge, r.state ?? '', ts].join('\n')).digest('base64url')
export const consentToken = (me: Me, r: AuthRequest) => { const ts = Date.now().toString(36); return `${ts}.${consentMac(me, r, ts)}` }
export function consentOk(token: unknown, me: Me, r: AuthRequest) {
  if (typeof token !== 'string') return false
  const [ts, mac] = token.split('.')
  const age = Date.now() - parseInt(ts ?? '', 36)
  return !!mac && age >= 0 && age < 15 * 60_000 && same(mac, consentMac(me, r, ts))
}

// the one-time code the app swaps for tokens
export async function issueCode(r: AuthRequest, me: Me) {
  const code = newToken('whco')
  await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date(Date.now() - DAY)))
  await db.insert(oauthCodes).values({
    codeHash: sha256(code), clientId: r.client.id, userId: me.id, redirectUri: r.redirectUri, codeChallenge: r.codeChallenge,
    scope: SCOPE, resource: r.resource, sessionVersion: me.sessionVersion, expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
  })
  await db.update(oauthClients).set({ lastUsedAt: new Date() }).where(eq(oauthClients.id, r.client.id))
  return code
}

// ───────────────────────────── tokens
// the app proving who it is: client_secret_basic, client_secret_post, or just its client_id (public apps, protected by PKCE)
async function appFor(p: URLSearchParams, authHeader: string | null): Promise<OAuthClient | Reply> {
  let id = p.get('client_id'), given = p.get('client_secret')
  if (authHeader && /^basic\s/i.test(authHeader)) {
    if (given) return failure(400, 'invalid_request', 'Send the client secret one way only.')
    const decoded = Buffer.from(authHeader.replace(/^basic\s+/i, ''), 'base64').toString('utf8'), i = decoded.indexOf(':')
    if (i < 0) return failure(401, 'invalid_client', 'The app’s details are wrong.')
    let bid: string, bsecret: string
    try { bid = decodeURIComponent(decoded.slice(0, i)); bsecret = decodeURIComponent(decoded.slice(i + 1)) } catch { return failure(401, 'invalid_client', 'The app’s details are wrong.') }
    if (id && id !== bid) return failure(400, 'invalid_request', 'The client_id doesn’t match.')
    id = bid; given = bsecret
  }
  const client = await findClient(id)
  if (!client) return failure(401, 'invalid_client', 'The hub doesn’t know this app. Connect it again.')
  if (client.authMethod !== 'none' && !(given && client.secretHash && same(sha256(given), client.secretHash))) return failure(401, 'invalid_client', 'The app’s secret didn’t match. Connect it again.')
  return client
}
const isReply = (x: OAuthClient | Reply): x is Reply => 'status' in x && 'json' in x

function newTokens() {
  const access = newToken('what'), refresh = newToken('whrt'), now = Date.now()
  return {
    rows: { accessHash: sha256(access), accessExpiresAt: new Date(now + ACCESS_SECONDS * 1000), refreshHash: sha256(refresh), refreshExpiresAt: new Date(now + REFRESH_DAYS * DAY) },
    reply: { status: 200, json: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE } } as Reply,
  }
}

// the token endpoint: a code for tokens, or a refresh token for new ones
export async function tokenRequest(p: URLSearchParams, authHeader: string | null): Promise<Reply> {
  const client = await appFor(p, authHeader)
  if (isReply(client)) return client
  const grant = p.get('grant_type')
  if (grant === 'authorization_code') return exchangeCode(client, p)
  if (grant === 'refresh_token') return refreshTokens(client, p)
  return failure(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.')
}

async function exchangeCode(client: OAuthClient, p: URLSearchParams): Promise<Reply> {
  const code = p.get('code'), verifier = p.get('code_verifier')
  if (!code || !verifier) return failure(400, 'invalid_request', 'code and code_verifier are required.')
  const hash = sha256(code)
  // claimed first, so a code works once at most; one that comes back ends the connection it made
  const [row] = await db.update(oauthCodes).set({ usedAt: new Date() }).where(and(eq(oauthCodes.codeHash, hash), isNull(oauthCodes.usedAt))).returning()
  if (!row) {
    const [used] = await db.select({ connectionId: oauthCodes.connectionId }).from(oauthCodes).where(eq(oauthCodes.codeHash, hash)).limit(1)
    if (used?.connectionId) await endConnection(used.connectionId, null, 'Its sign-in code was used twice')
    return failure(400, 'invalid_grant', 'This code was already used or doesn’t exist. Connect again.')
  }
  const spent = failure(400, 'invalid_grant', 'This code can’t be used. Connect again.')
  if (row.clientId !== client.id || row.expiresAt.getTime() < Date.now()) return spent
  const uri = p.get('redirect_uri')
  if (uri && uri !== row.redirectUri) return spent
  if (!PKCE.test(verifier) || createHash('sha256').update(verifier).digest('base64url') !== row.codeChallenge) return failure(400, 'invalid_grant', 'The code verifier didn’t match.')
  const resource = p.get('resource')
  if (resource && !sameResource(resource)) return failure(400, 'invalid_target', `This hub’s resource is ${mcpUrl()}.`)
  const me = await meById(row.userId, row.sessionVersion)
  if (!me || connectProblem(me)) return spent
  const t = newTokens()
  const [conn] = await db.insert(appConnections).values({ clientId: client.id, userId: me.id, app: client.app, scope: row.scope, resource: row.resource, sessionVersion: row.sessionVersion, ...t.rows }).returning({ id: appConnections.id })
  await db.update(oauthCodes).set({ connectionId: conn.id }).where(eq(oauthCodes.codeHash, hash))
  await db.update(oauthClients).set({ lastUsedAt: new Date() }).where(eq(oauthClients.id, client.id))
  await audit(me, 'app.connect', me, { app: client.app })
  return t.reply
}

async function refreshTokens(client: OAuthClient, p: URLSearchParams): Promise<Reply> {
  const rt = p.get('refresh_token')
  if (!rt) return failure(400, 'invalid_request', 'refresh_token is required.')
  const hash = sha256(rt), ended = failure(400, 'invalid_grant', 'This connection has ended. Connect the hub again.')
  const [conn] = await db.select().from(appConnections).where(eq(appConnections.refreshHash, hash)).limit(1)
  if (!conn) {
    // a refresh token that was already replaced: someone may have a copy, so the connection ends (unless the app just retried)
    const [old] = await db.select().from(appConnections).where(and(eq(appConnections.prevRefreshHash, hash), isNull(appConnections.revokedAt))).limit(1)
    if (old && !(old.rotatedAt && Date.now() - old.rotatedAt.getTime() < 2 * 60_000)) await endConnection(old.id, null, 'A replaced sign-in token was used again')
    return ended
  }
  if (conn.clientId !== client.id || conn.revokedAt || conn.refreshExpiresAt.getTime() < Date.now() || conn.resource !== mcpUrl()) return ended
  const resource = p.get('resource')
  if (resource && !sameResource(resource)) return failure(400, 'invalid_target', `This hub’s resource is ${mcpUrl()}.`)
  const me = await meById(conn.userId, conn.sessionVersion)
  if (!me || connectProblem(me)) return ended
  const t = newTokens()
  const [ok] = await db.update(appConnections).set({ ...t.rows, prevRefreshHash: hash, rotatedAt: new Date() })
    .where(and(eq(appConnections.id, conn.id), eq(appConnections.refreshHash, hash), isNull(appConnections.revokedAt))).returning({ id: appConnections.id })
  return ok ? t.reply : ended
}

// the app giving a token back (RFC 7009): always answered "fine", found or not
export async function revokeRequest(p: URLSearchParams, authHeader: string | null): Promise<Reply> {
  const client = await appFor(p, authHeader)
  if (isReply(client)) return client
  const token = p.get('token')
  if (token) {
    const hash = sha256(token)
    const [conn] = await db.select({ id: appConnections.id, clientId: appConnections.clientId, userId: appConnections.userId, app: appConnections.app, revokedAt: appConnections.revokedAt })
      .from(appConnections).where(or(eq(appConnections.accessHash, hash), eq(appConnections.refreshHash, hash))).limit(1)
    if (conn && conn.clientId === client.id && !conn.revokedAt) {
      await endConnection(conn.id, null, `Disconnected in ${conn.app}`)
      const [u] = await db.select({ id: users.id, name: users.name, username: users.username }).from(users).where(eq(users.id, conn.userId)).limit(1)
      if (u) await audit(null, 'app.disconnect', u, { app: conn.app })
    }
  }
  return { status: 200, json: {} }
}

export async function endConnection(id: string, by: string | null, reason: string) {
  await db.update(appConnections).set({ revokedAt: new Date(), revokedBy: by, revokeReason: reason }).where(and(eq(appConnections.id, id), isNull(appConnections.revokedAt)))
}

// ───────────────────────────── requests to /mcp
// the person a request comes from, by its access token (null = no usable token)
export async function callerOf(authHeader: string | null): Promise<{ me: Me; connection: Connection } | null> {
  const m = /^Bearer\s+(\S{20,400})$/i.exec(authHeader ?? '')
  if (!m) return null
  const [conn] = await db.select().from(appConnections).where(eq(appConnections.accessHash, sha256(m[1]))).limit(1)
  if (!conn || conn.revokedAt || conn.accessExpiresAt.getTime() < Date.now() || conn.resource !== mcpUrl()) return null
  const me = await meById(conn.userId, conn.sessionVersion)
  if (!me || connectProblem(me)) return null
  if (!conn.lastUsedAt || Date.now() - conn.lastUsedAt.getTime() > 5 * 60_000) await db.update(appConnections).set({ lastUsedAt: new Date() }).where(eq(appConnections.id, conn.id))
  return { me, connection: conn }
}

// ───────────────────────────── for the account and people pages
// someone's connections that still work
export async function liveConnections(u: { id: string; sessionVersion: number }) {
  return db.select({ id: appConnections.id, app: appConnections.app, name: oauthClients.name, createdAt: appConnections.createdAt, lastUsedAt: appConnections.lastUsedAt })
    .from(appConnections).innerJoin(oauthClients, eq(oauthClients.id, appConnections.clientId))
    .where(and(eq(appConnections.userId, u.id), eq(appConnections.sessionVersion, u.sessionVersion), isNull(appConnections.revokedAt), gt(appConnections.refreshExpiresAt, new Date())))
    .orderBy(desc(appConnections.createdAt))
}
