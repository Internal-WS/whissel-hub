// Downloading an image from a link someone gave (the connector's add_client_images), safely:
// - share links become direct downloads (Google Drive and Dropbox files); folder links are refused with a clear reason
// - https only; every address a host resolves to is checked when the connection is made (so a DNS answer can't swap in a
//   private address after the check), private, local, link-local and cloud metadata addresses are refused, and the same
//   checks run again on every redirect (5 at most)
// - a size limit enforced while the file streams in, and a time limit for the whole download
// - the file's real type is read from its bytes (src/lib/library.ts sniff): a web page (sign-in, preview, virus scan)
//   is reported as not publicly accessible
// Plain module (no server-only): the connector and the tests use it.
import { lookup as dnsLookup } from 'node:dns'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { MAX_BYTES, sniff } from './library'

// a problem with one link, in words the person can act on
export class LinkError extends Error {}

// ── addresses that are never fetched
const blocked = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2001:db8::', 32], ['2001::', 32], ['100::', 64],
] as const) blocked.addSubnet(net, bits, 'ipv6')

// an IPv6 address as 8 numbers, or null
function groups6(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (v4) {
    const p = v4[1].split('.').map(Number)
    if (p.some((n) => n > 255)) return null
    s = s.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`
  }
  const [head, tail] = s.split('::')
  const a = head ? head.split(':') : [], b = tail !== undefined && tail ? tail.split(':') : []
  const fill = s.includes('::') ? 8 - a.length - b.length : 0
  const all = [...a, ...Array(fill).fill('0'), ...b].map((x) => parseInt(x, 16))
  return all.length === 8 && all.every((n) => n >= 0 && n <= 0xffff) ? all : null
}
const dotted = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
// the IPv4 address inside an IPv6 one (mapped ::ffff:a.b.c.d, NAT64 64:ff9b::, 6to4 2002::, the old ::a.b.c.d)
function v4Inside(g: number[]) {
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return dotted(g[6], g[7])
  if (g.slice(0, 6).every((n) => n === 0)) return dotted(g[6], g[7])
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)) return dotted(g[6], g[7])
  if (g[0] === 0x2002) return dotted(g[1], g[2])
  return null
}
export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return blocked.check(ip, 'ipv4')
  if (v !== 6) return true
  const g = groups6(ip)
  if (!g) return true
  const inner = v4Inside(g)
  return (inner !== null && isBlockedIp(inner)) || blocked.check(ip, 'ipv6')
}

// ── share links to direct downloads
const FOLDER = 'That’s a folder link. Send a link to each file instead (open the file and copy its link).'
export function directUrl(raw: string): { url: string } | { error: string } {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return { error: 'That isn’t a link.' } }
  if (u.protocol !== 'https:') return { error: 'Only https links are allowed.' }
  if (u.username || u.password) return { error: 'Links with a user name or password in them aren’t allowed.' }
  const host = u.hostname.toLowerCase(), path = u.pathname
  if (host === 'docs.google.com') return { error: 'That’s a Google Docs, Sheets or Slides file, not an image file.' }
  if (host === 'drive.google.com') {
    if (/\/folders\//.test(path) || path.startsWith('/folderview') || /^\/drive\/(u\/\d+\/)?(my-drive|shared-with-me|recent)/.test(path)) return { error: FOLDER }
    const id = /\/file\/d\/([\w-]{10,})/.exec(path)?.[1] ?? (/^\/(open|uc)$/.test(path) ? u.searchParams.get('id') : null)
    if (!id || !/^[\w-]{10,}$/.test(id)) return { error: 'That Google Drive link doesn’t point to a file. Open the file and copy its link.' }
    return { url: `https://drive.usercontent.google.com/download?id=${id}&export=download` }
  }
  if (host === 'dropbox.com' || host === 'www.dropbox.com') {
    if (path.startsWith('/scl/fo/') || path.startsWith('/sh/')) return { error: FOLDER }
    if (!path.startsWith('/scl/fi/') && !path.startsWith('/s/')) return { error: 'That Dropbox link isn’t a shared file link. Use Share → Copy link on the file.' }
    u.searchParams.delete('dl'); u.searchParams.delete('raw'); u.searchParams.set('dl', '1')
    return { url: u.toString() }
  }
  return { url: u.toString() }
}

// ── the download
type Address = { address: string; family: number }
export type DownloadOptions = {
  maxBytes?: number; timeoutMs?: number; maxRedirects?: number
  accept?: string // what the request asks for (images unless said otherwise; the site scan asks for the page)
  resolve?: (host: string) => Promise<Address[]> // for the tests; the real DNS otherwise
  isBlocked?: (ip: string) => boolean
  ca?: string | Buffer
}
export type Downloaded = { bytes: Buffer; finalUrl: string; contentType: string | null; fileName: string | null }
const realResolve = (host: string) => new Promise<Address[]>((ok, no) => dnsLookup(host, { all: true, verbatim: true }, (e, a) => (e ? no(e) : ok(a))))
const PRIVATE = 'The link points to a private or internal address, so it wasn’t opened.'

function nameFrom(disposition: string | undefined, url: URL) {
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition ?? '')?.[1]
  const plain = /filename\s*=\s*"?([^";]+)"?/.exec(disposition ?? '')?.[1]
  let n = star ?? plain ?? decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
  try { if (star) n = decodeURIComponent(star) } catch { /* keep it as it is */ }
  return n.trim() || null
}

type Hop = { status: number; headers: Record<string, string | string[] | undefined>; body?: Buffer }
function fetchOnce(u: URL, o: Required<Pick<DownloadOptions, 'resolve' | 'isBlocked'>> & { ca?: string | Buffer; max: number; deadline: number; accept?: string }): Promise<Hop> {
  return new Promise((done, fail) => {
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && o.isBlocked(host)) return fail(new LinkError(PRIVATE))
    // checked when the connection is made, for every address the name resolves to
    const lookup = (hostname: string, opts: { all?: boolean; family?: number }, cb: (e: Error | null, a?: string | Address[], f?: number) => void) => {
      o.resolve(hostname).then((list) => {
        const usable = opts.family ? list.filter((a) => a.family === opts.family) : list
        if (!list.length || !usable.length) return cb(new LinkError(`Couldn’t find ${hostname}.`))
        if (list.some((a) => o.isBlocked(a.address))) return cb(new LinkError(PRIVATE))
        return opts.all ? cb(null, usable) : cb(null, usable[0].address, usable[0].family)
      }, () => cb(new LinkError(`Couldn’t find ${hostname}.`)))
    }
    const left = o.deadline - Date.now()
    if (left <= 0) return fail(new LinkError('It took too long to download.'))
    const req = https.request(u, {
      method: 'GET', lookup: lookup as never, ca: o.ca, timeout: Math.min(left, 20_000),
      headers: { 'user-agent': 'WhisselHub/1.0 (image import)', accept: o.accept ?? 'image/*,*/*;q=0.5' },
    }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400) { res.resume(); return done({ status, headers: res.headers }) }
      if (status !== 200) { res.resume(); return done({ status, headers: res.headers }) }
      const declared = Number(res.headers['content-length'] ?? 0)
      if (declared > o.max) { req.destroy(); return fail(new LinkError(`It’s over ${o.max / 1024 / 1024} MB, the library’s limit.`)) }
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > o.max) { req.destroy(new LinkError(`It’s over ${o.max / 1024 / 1024} MB, the library’s limit.`)); return }
        parts.push(c)
      })
      res.on('end', () => done({ status, headers: res.headers, body: Buffer.concat(parts) }))
      res.on('error', (e) => fail(e))
    })
    const timer = setTimeout(() => req.destroy(new LinkError('It took too long to download.')), left)
    req.on('timeout', () => req.destroy(new LinkError('It took too long to download.')))
    req.on('error', (e) => fail(e instanceof LinkError ? e : new LinkError(`Couldn’t download it (${(e as NodeJS.ErrnoException).code ?? e.message}).`)))
    req.on('close', () => clearTimeout(timer))
    req.end()
  })
}

export async function downloadImage(start: string, o: DownloadOptions = {}): Promise<Downloaded> {
  const max = o.maxBytes ?? MAX_BYTES, deadline = Date.now() + (o.timeoutMs ?? 30_000), maxRedirects = o.maxRedirects ?? 5
  const opts = { resolve: o.resolve ?? realResolve, isBlocked: o.isBlocked ?? isBlockedIp, ca: o.ca, max, deadline, accept: o.accept }
  let url = new URL(start)
  for (let hop = 0; ; hop++) {
    if (url.protocol !== 'https:') throw new LinkError(hop ? 'It redirected to a link that isn’t https, so it wasn’t followed.' : 'Only https links are allowed.')
    if (url.username || url.password) throw new LinkError('Links with a user name or password in them aren’t allowed.')
    const r = await fetchOnce(url, opts)
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.location
      if (!loc || typeof loc !== 'string') throw new LinkError(`The link answered ${r.status} without saying where to go.`)
      if (hop >= maxRedirects) throw new LinkError('It redirected too many times.')
      url = new URL(loc, url)
      continue
    }
    if (r.status === 401 || r.status === 403) throw new LinkError(`The file isn’t publicly accessible (the link answered ${r.status}). Share it with “Anyone with the link”, or send a direct link.`)
    if (r.status === 404) throw new LinkError('The file wasn’t found (404).')
    if (r.status === 429) throw new LinkError('The site is limiting downloads (429). Try again later.')
    if (r.status !== 200 || !r.body) throw new LinkError(`The link answered ${r.status}.`)
    const type = typeof r.headers['content-type'] === 'string' ? r.headers['content-type'] : null
    return { bytes: r.body, finalUrl: url.toString(), contentType: type, fileName: nameFrom(r.headers['content-disposition'] as string | undefined, url) }
  }
}

// why a downloaded file can't go in the library, or null when it can (the same types as the Images tab)
export function imageProblem(bytes: Buffer, contentType: string | null): string | null {
  if (sniff(bytes)) return null
  const head = bytes.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase()
  const brand = bytes.subarray(4, 12).toString('latin1')
  if (/^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(brand)) return 'It’s a HEIC (iPhone) photo, which the library can’t read. Export it as JPEG first.'
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'It’s an SVG, which the library doesn’t take (JPEG, PNG, WebP, GIF or AVIF only).'
  if (contentType?.toLowerCase().includes('text/html') || head.startsWith('<')) {
    return 'The file isn’t publicly accessible: the link opened a web page (a sign-in, preview or virus-scan page), not the file. Share it with “Anyone with the link”, or send a direct link to the file.'
  }
  return 'It isn’t a JPEG, PNG, WebP, GIF or AVIF image.'
}
