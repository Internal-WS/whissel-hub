// Photos from a client's live site, for drafts waiting under My work → Images needed: reads one page of the client's own
// website (the deliverable's live URL, the address the person typed, or the home page) and lists the photos on it, so the
// team can tick some to bring into the client's library (src/actions/work.ts photosFromSite). The page and the photos are
// fetched with src/lib/remoteImage.ts (https only, private addresses refused on connect and on every redirect, size and
// time limits). Only pages on the client's own website are read. Plain module: the tests use it.
import { DownloadOptions, LinkError, downloadImage } from './remoteImage'

export type SiteImage = { url: string; alt: string | null }
const MAX_PAGE = 3 * 1024 * 1024, MAX_FOUND = 40
// logos, icons, tracking pixels and placeholders: never photos worth using
const NOT_PHOTO = /(^|[\/_.-])(logo|icon|favicon|sprite|avatar|badge|spinner|loader|loading|pixel|placeholder|blank|spacer|emoji|gravatar|flag|arrow|star|rating|payment|social)s?([\/_.-]|$)/i

const host = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, '') } catch { return null } }

// the page to read: https, and on the client's own website (its www or bare name, or a subdomain of it)
export function sitePage(raw: string | null | undefined, website: string | null | undefined): { url: string } | { error: string } {
  const site = website?.trim() ? host(/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`) : null
  if (!site) return { error: 'This client has no website saved. Add it on their settings first.' }
  const text = (raw ?? '').trim() || `https://${site}/`
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`) } catch { return { error: 'That isn’t a web address.' } }
  if (u.protocol === 'http:') u.protocol = 'https:'
  if (u.protocol !== 'https:' || u.username || u.password) return { error: 'Only https pages can be read.' }
  const h = u.hostname.toLowerCase().replace(/^www\./, '')
  if (h !== site && !h.endsWith(`.${site}`)) return { error: `Only pages on ${site} can be read.` }
  u.hash = ''
  return { url: u.toString() }
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : null
}
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/gi, '/')
// the widest picture in a srcset
function widest(srcset: string | null) {
  if (!srcset) return null
  let best: { url: string; w: number } | null = null
  for (const part of decode(srcset).split(/,\s+(?=\S)/)) {
    const [url, size] = part.trim().split(/\s+/)
    const w = size?.endsWith('w') ? Number.parseInt(size, 10) : size?.endsWith('x') ? Number.parseFloat(size) * 1000 : 1
    if (url && (!best || w > best.w)) best = { url, w }
  }
  return best?.url ?? null
}

// the photos on a page's HTML, biggest version of each, social preview image first, at most 40
export function imagesIn(html: string, pageUrl: string): SiteImage[] {
  const found: SiteImage[] = [], seen = new Set<string>()
  const add = (raw: string | null, alt: string | null, w?: string | null, h?: string | null) => {
    if (!raw || found.length >= MAX_FOUND) return
    let u: URL
    try { u = new URL(decode(raw.trim()), pageUrl) } catch { return }
    if (u.protocol === 'http:') u.protocol = 'https:'
    if (u.protocol !== 'https:' || /\.(svg|ico)$/i.test(u.pathname) || NOT_PHOTO.test(u.pathname)) return
    if (alt && /\b(logo|icon)s?\b/i.test(alt)) return
    if ((w && Number.parseInt(w, 10) < 200) || (h && Number.parseInt(h, 10) < 150)) return
    const key = `${u.hostname}${u.pathname}`.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    found.push({ url: u.toString(), alt: alt ? decode(alt).slice(0, 250) || null : null })
  }
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const k = (attr(m[0], 'property') ?? attr(m[0], 'name') ?? '').toLowerCase()
    if (k === 'og:image' || k === 'og:image:secure_url' || k === 'twitter:image') add(attr(m[0], 'content'), null)
  }
  for (const m of html.matchAll(/<(img|source)\b[^>]*>/gi)) {
    const t = m[0]
    const src = widest(attr(t, 'data-srcset') ?? attr(t, 'srcset')) ?? attr(t, 'data-src') ?? attr(t, 'data-lazy-src') ?? attr(t, 'data-original') ?? attr(t, 'src')
    if (src?.startsWith('data:')) continue
    add(src, attr(t, 'alt'), attr(t, 'width'), attr(t, 'height'))
  }
  for (const m of html.matchAll(/background-image\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) add(m[1], null)
  return found
}

// reads the page and lists its photos
export async function scanPage(url: string, o: DownloadOptions = {}): Promise<SiteImage[]> {
  const page = await downloadImage(url, { maxBytes: MAX_PAGE, timeoutMs: 15_000, accept: 'text/html,application/xhtml+xml', ...o })
  const type = page.contentType ?? ''
  if (type && !/html|xml/i.test(type)) throw new LinkError('That address isn’t a web page.')
  return imagesIn(page.bytes.toString('utf8'), page.finalUrl)
}
