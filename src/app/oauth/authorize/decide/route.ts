// Allow or Cancel on the connect page (../page.tsx). The form must come from the hub's own page (Origin) and carry the page's
// token, which is tied to this person and this request (src/lib/oauth.ts); everything is checked again before a code is made.
import { getMe } from '@/lib/perm'
import { AUTH_PARAMS, checkAuthorize, connectProblem, consentOk, hubBase, issueCode, limiter, withParams } from '@/lib/oauth'
import { requestIp } from '@/lib/login'

export const dynamic = 'force-dynamic'
const tries = limiter(30, 15 * 60_000)

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const page = (title: string, text: string, status: number) => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)} · Whissel Hub</title>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.5rem">${esc(title)}</h1><p>${esc(text)}</p></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } },
)
const goTo = (url: string) => new Response(null, { status: 303, headers: { location: url, 'cache-control': 'no-store' } })

export async function POST(req: Request) {
  if (req.headers.get('origin') !== new URL(hubBase()).origin) return page('Start again', 'This form only works from the hub’s own page. Start again from Claude or Grok.', 403)
  if (!tries(requestIp(req.headers))) return page('Too many tries', 'Wait 15 minutes, then start again from Claude or Grok.', 429)
  const fd = await req.formData().catch(() => null)
  if (!fd) return page('Start again', 'The form didn’t come through. Start again from Claude or Grok.', 400)
  const get = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v ? v : null }
  const check = await checkAuthorize(get)
  if (!check.ok) return 'redirect' in check ? goTo(check.redirect) : page('Can’t connect', check.page, 400)
  const me = await getMe()
  if (!me) {
    const params = new URLSearchParams()
    for (const k of AUTH_PARAMS) { const v = get(k); if (v) params.set(k, v) }
    return goTo(`/login?next=${encodeURIComponent(`/oauth/authorize?${params}`)}`)
  }
  const problem = connectProblem(me)
  if (problem) return page('Can’t connect', problem, 403)
  const r = check.req
  if (!consentOk(fd.get('csrf'), me, r)) return page('This page expired', 'Start again from Claude or Grok.', 400)
  const state: Record<string, string> = r.state ? { state: r.state } : {}
  if (fd.get('decision') !== 'allow') return goTo(withParams(r.redirectUri, { error: 'access_denied', error_description: 'The person cancelled.', ...state, iss: hubBase() }))
  return goTo(withParams(r.redirectUri, { code: await issueCode(r, me), ...state, iss: hubBase() }))
}
