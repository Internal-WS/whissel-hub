// Photos for live deliverables that have none in the hub (most were imported from the Sheets and Docs without their
// images): read each one's live page and take the article's own photos (the featured / social image and the pictures in
// the post itself, not the site's header, footer, sidebar, author box or related posts), save the hub's own copy in the
// client's library (tagged Website, remembered by source_ref = site:<url> so a photo is brought in once and reused), and
// attach them, the first as featured. Used by `pnpm images:from-live` (scripts/images-from-live.ts).
// Pages and photos are fetched with src/lib/remoteImage.ts (https only, private addresses refused, size and time limits).
// Plain module (no server-only): the script runs outside Next.js.
import { and, eq, isNull, max } from 'drizzle-orm'
import { contentImages, libraryImages, libraryImageTags } from '../db/schema'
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
    const at = html.search(/class\s*=\s*["'][^"']*\b(elementor-widget-theme-post-content|entry-content|post-content|blog-content|article-content|article-body|post-body|single-content|blog-post-content|rich-text)\b/i)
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
