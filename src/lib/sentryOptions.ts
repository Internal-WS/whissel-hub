// What goes to Sentry, for the hub's server (src/sentry.server.config.ts, src/sentry.edge.config.ts), the browser
// (src/instrumentation-client.ts) and the nightly jobs (src/jobs/sentry.ts): errors and where they happened, never what
// people typed. Request bodies (sign-in and password forms included), cookies and most headers are dropped, secret values
// in addresses (the lead form key, tokens) are blanked, console lines aren't kept, and nothing about the signed-in
// person is sent. Nothing at all is sent unless a DSN is set. Performance tracing is left off; turning it on would need a
// beforeSendSpan that cleans addresses the same way.
import type { Breadcrumb, Event } from '@sentry/nextjs'

const SECRET = /^(k|key|api_?key|access_token|refresh_token|id_token|token|client_secret|secret|password|code|sig|signature)$/i
const KEEP_HEADERS = new Set(['user-agent', 'content-type', 'accept', 'next-action'])

// "c=acme&k=abc123" → "c=acme&k=filtered"
const cleanQuery = (query: string) => {
  const params = new URLSearchParams(query)
  let hit = false
  for (const k of new Set(params.keys())) if (SECRET.test(k)) { params.set(k, 'filtered'); hit = true }
  return hit ? params.toString() : query
}

// the same for the query part of an address, relative or absolute
export const cleanUrl = (url: string) => {
  const q = url.indexOf('?')
  if (q < 0) return url
  const h = url.indexOf('#', q), end = h < 0 ? url.length : h
  return `${url.slice(0, q + 1)}${cleanQuery(url.slice(q + 1, end))}${url.slice(end)}`
}

export function cleanEvent<E extends Event>(event: E): E {
  const r = event.request
  if (r) {
    delete r.data
    delete r.cookies
    if (r.url) r.url = cleanUrl(r.url)
    if (r.query_string) r.query_string = cleanQuery(typeof r.query_string === 'string' ? r.query_string : new URLSearchParams(r.query_string).toString())
    if (r.headers) r.headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => KEEP_HEADERS.has(k.toLowerCase())))
  }
  delete event.user
  if (event.transaction) event.transaction = cleanUrl(event.transaction)
  return event
}

export function cleanBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  if (b.category === 'console') return null
  const d = b.data
  if (d) {
    for (const k of ['url', 'from', 'to']) if (typeof d[k] === 'string') d[k] = cleanUrl(d[k])
    if (typeof d['http.query'] === 'string') d['http.query'] = `?${cleanQuery(d['http.query'].replace(/^\?/, ''))}`
  }
  return b
}

export const sentryOptions = (dsn: string) => ({
  dsn,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  sendDefaultPii: false,
  beforeSend: cleanEvent,
  beforeBreadcrumb: cleanBreadcrumb,
})
