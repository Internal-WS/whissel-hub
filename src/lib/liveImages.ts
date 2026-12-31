// Photos for live deliverables that have none in the hub (most were imported from the Sheets and Docs without their
// images): read each one's live page and take the article's own photos (the featured / social image and the pictures in
// the post itself, not the site's header, footer, sidebar, author box or related posts), save the hub's own copy in the
// client's library (tagged Website, remembered by source_ref = site:<url> so a photo is brought in once and reused), and
// attach them, the first as featured. Used by `pnpm images:from-live` (scripts/images-from-live.ts).
// Pages and photos are fetched with src/lib/remoteImage.ts (https only, private addresses refused, size and time limits).
// Plain module (no server-only): the script runs outside Next.js.
import { and, eq, inArray, isNull, max, notExists, sql } from 'drizzle-orm'
import { clients, contentImages, contentItems, libraryImages, libraryImageTags } from '../db/schema'
import { logEvent } from './events'
import type { Db } from './files'
import { ImageError, cleanFileName, libraryTagId, saveLibraryFile, sha256 } from './library'
import { LinkError, downloadImage, imageProblem } from './remoteImage'
import { imagesIn, type SiteImage } from './siteImages'

// the part of the page that is the article: <article>, else the post-content block, else <main>; cut before the
// author box, sharing buttons, related posts and comments
export function articleRegion(html: string): string | null {
  // the biggest <article> that isn't a card in a list of posts
  const CARD = /\bclass\s*=\s*["'][^"']*\b(elementor-post|grid-item|post-card|card|related|recent|teaser)\b/i
  const arts = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)].map((m) => m[0]).filter((a) => !CARD.test(a.slice(0, a.indexOf('>') + 1)))
  const art = arts.sort((a, b) => b.length - a.length)[0]
  let region = art && art.length > 800 ? art : null
  if (!region) {
    const at = html.search(/class\s*=\s*["'][^"']*\b(elementor-widget-theme-post-content|entry-content|post-content|blog-content|article-content|article-body|post-body|single-content|blog-post-content|rich-text|w-richtext)\b/i)
    if (at >= 0) region = html.slice(at, at + 150_000)
  }
  if (!region) region = /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0] ?? null
  if (!region) return null
  const cut = region.slice(1).search(/class\s*=\s*["'][^"']*\b(related|share|sharing|social|comments?|author|post-navigation|newsletter|sidebar|elementor-posts|posts-container|post-grid|recent-posts|more-posts|elementor-widget-posts)\b|<footer\b|<aside\b/i)
  return cut > 0 ? region.slice(0, cut + 1) : region
}

// the social image first, then the article's own photos
export function articleImages(html: string, pageUrl: string, most = 4): SiteImage[] {
  const head = /<head\b[\s\S]*?<\/head>/i.exec(html)?.[0] ?? ''
  const og = imagesIn(head, pageUrl).slice(0, 1)
  const region = articleRegion(html)
  const body = region ? imagesIn(region, pageUrl) : []
  const seen = new Set(og.map((i) => i.url))
  return [...og, ...body.filter((i) => !seen.has(i.url))].slice(0, most)
}

export async function scanArticle(url: string, most = 4): Promise<SiteImage[]> {
  const page = await downloadImage(url, { maxBytes: 3 * 1024 * 1024, timeoutMs: 15_000, accept: 'text/html,application/xhtml+xml' })
  if (page.contentType && !/html|xml/i.test(page.contentType)) throw new LinkError('That address isn’t a web page.')
  return articleImages(page.bytes.toString('utf8'), page.finalUrl, most)
}

// one photo into the client's library (or the one already there), its id
export async function siteImageId(db: Db, clientId: string, img: SiteImage, by: string | null, tagId: string): Promise<string> {
  const ref = `site:${img.url.slice(0, 900)}`
  const [had] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.sourceRef, ref), isNull(libraryImages.archivedAt))).limit(1)
  if (had) return had.id
  // a WordPress size (photo-1024x666.jpg): the full-size original first, the size as it was if there isn't one
  const full = img.url.replace(/-\d{2,5}x\d{2,5}(\.[a-z]{3,4})(\?.*)?$/i, '$1')
  const got = full !== img.url ? await downloadImage(full).catch(() => downloadImage(img.url)) : await downloadImage(img.url)
  const problem = imageProblem(got.bytes, got.contentType)
  if (problem) throw new ImageError(problem)
  const [dup] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.contentSha256, sha256(got.bytes)), isNull(libraryImages.archivedAt))).limit(1)
  if (dup) return dup.id
  const name = cleanFileName(got.fileName)
  const saved = await saveLibraryFile(db, clientId, got.bytes, { uploadedBy: by, originalName: name })
  const [row] = await db.insert(libraryImages).values({ clientId, ...saved, originalName: name, altText: img.alt, uploadedBy: by, sourceRef: ref }).onConflictDoNothing().returning({ id: libraryImages.id })
  const id = row?.id ?? (await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.sourceRef, ref))).limit(1))[0].id
  await db.insert(libraryImageTags).values({ imageId: id, tagId }).onConflictDoNothing()
  return id
}

// put photos on a deliverable, in order (the first is featured if it has none), logged in its History
export async function attachInOrder(db: Db, itemId: string, picks: { id: string; alt: string | null; name: string | null }[], by: string | null) {
  const have = await db.select({ imageId: contentImages.imageId, featured: contentImages.featured }).from(contentImages).where(eq(contentImages.itemId, itemId))
  let [{ top }] = await db.select({ top: max(contentImages.sort) }).from(contentImages).where(eq(contentImages.itemId, itemId))
  let featured = have.some((h) => h.featured), n = 0
  for (const p of picks) {
    if (have.some((h) => h.imageId === p.id)) continue
    const added = await db.insert(contentImages).values({ itemId, imageId: p.id, altText: p.alt, featured: !featured, sort: (top = (top ?? 0) + 1) }).onConflictDoNothing().returning({ id: contentImages.id })
    if (added.length) { n++; featured = true; await logEvent(db, { itemId, type: 'image_added', byUser: by, via: 'live site', note: p.name ?? p.alt }) }
  }
  return n
}

export const websiteTag = (db: Db, clientId: string) => libraryTagId(db, clientId, 'Website')

// ── the whole fill, shared by the command and the hub's button (Agency Hub → Photos from live pages)
export type FillOptions = { clientId?: string | null; slug?: string | null; kinds?: string[]; limit?: number; most?: number; common?: number; write: boolean; by: string | null }
export type FillClient = { clientId: string; name: string; pages: number; withPhotos: number; photos: number; unread: number; siteWide: number; attached: number; examples: string[]; why: string[] }
export type FillProgress = { phase: 'reading' | 'saving' | 'done'; total: number; read: number; unread: number; saved: number; attached: number; photoErrors: number; clients: FillClient[] }
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

// the live deliverables with no photo at all (an https live URL; GBP posts never)
export async function liveWithoutPhotos(db: Db, o: Pick<FillOptions, 'clientId' | 'slug' | 'kinds' | 'limit'>) {
  const kinds = o.kinds?.length ? o.kinds : ['blog']
  return db.select({ id: contentItems.id, clientId: contentItems.clientId, client: clients.name, url: contentItems.liveUrl })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), o.clientId ? eq(clients.id, o.clientId) : undefined, o.slug ? eq(clients.slug, o.slug) : undefined,
      kinds.includes('all') ? sql`${contentItems.kind} <> 'gbp'` : inArray(contentItems.kind, kinds),
      sql`${contentItems.liveUrl} ~* '^https?://'`,
      notExists(db.select({ x: sql`1` }).from(contentImages).where(eq(contentImages.itemId, contentItems.id)))))
    .orderBy(clients.name, contentItems.period)
    .limit(o.limit || 100_000)
}

// reads every page first, leaves out photos on `common` or more of a client's pages, then (write) saves and attaches;
// `tick` is called as it goes with the progress so far
export async function fillFromLive(db: Db, o: FillOptions, tick: (p: FillProgress) => void = () => {}): Promise<FillProgress> {
  const most = Math.min(10, Math.max(1, o.most ?? 4)), common = Math.max(2, o.common ?? 3)
  const items = await liveWithoutPhotos(db, o)
  const p: FillProgress = { phase: 'reading', total: items.length, read: 0, unread: 0, saved: 0, attached: 0, photoErrors: 0, clients: [] }
  tick(p)
  const found = new Map<string, SiteImage[]>(), failed = new Map<string, string>()
  for (const it of items) {
    try { found.set(it.id, await scanArticle(it.url!.replace(/^http:/i, 'https:'), most + 3)) } catch (e) { failed.set(it.id, e instanceof Error ? e.message : String(e)); p.unread++ }
    p.read++
    tick(p)
    await pause(250)
  }
  const seenOn = new Map<string, number>()
  for (const it of items) for (const img of found.get(it.id) ?? []) seenOn.set(`${it.clientId} ${img.url}`, (seenOn.get(`${it.clientId} ${img.url}`) ?? 0) + 1)
  const picks = new Map(items.map((it) => [it.id, (found.get(it.id) ?? []).filter((img) => (seenOn.get(`${it.clientId} ${img.url}`) ?? 0) < common).slice(0, most)]))
  for (const [clientId, name] of new Map(items.map((i) => [i.clientId, i.client]))) {
    const mine = items.filter((i) => i.clientId === clientId), withPhotos = mine.filter((i) => picks.get(i.id)!.length)
    p.clients.push({
      clientId, name, pages: mine.length, withPhotos: withPhotos.length, photos: withPhotos.reduce((n, i) => n + picks.get(i.id)!.length, 0),
      unread: mine.filter((i) => failed.has(i.id)).length, siteWide: [...seenOn.entries()].filter(([k, v]) => k.startsWith(`${clientId} `) && v >= common).length, attached: 0,
      examples: withPhotos.slice(0, 2).map((i) => `${i.url} → ${picks.get(i.id)!.map((x) => x.url.split('/').pop()).join(', ')}`),
      why: [...new Set(mine.map((i) => failed.get(i.id)).filter((w): w is string => !!w))].slice(0, 2),
    })
  }
  if (o.write) {
    p.phase = 'saving'
    tick(p)
    for (const c of p.clients) {
      const todo = items.filter((i) => i.clientId === c.clientId && picks.get(i.id)!.length)
      if (!todo.length) continue
      const tag = await websiteTag(db, c.clientId)
      for (const it of todo) {
        const ids: { id: string; alt: string | null; name: string | null }[] = []
        for (const img of picks.get(it.id)!) {
          try { ids.push({ id: await siteImageId(db, c.clientId, img, o.by, tag), alt: img.alt, name: img.url.split('/').pop() ?? null }) } catch { p.photoErrors++ }
          await pause(150)
        }
        if (ids.length) { const n = await attachInOrder(db, it.id, ids, o.by); c.attached += n; p.attached += n; p.saved++ }
        tick(p)
      }
    }
  }
  p.phase = 'done'
  tick(p)
  return p
}
