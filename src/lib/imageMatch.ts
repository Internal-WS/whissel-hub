// A deliverable's library photos: attaching them (the deliverable's Images picker and the connector), and choosing
// them by their tags for a draft Claude or Grok saved (save_draft). Only the client's own library photos are ever
// used; images from outside the library never go on a deliverable.
import 'server-only'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentImages, imageTags, libraryImages, libraryImageTags } from '@/db/schema'
import { logEvent } from '@/lib/events'

// attach library photos to a deliverable (the client's own, not deleted); the first one added becomes the featured one
export async function attachLibraryImages(itemId: string, clientId: string, imageIds: string[], by: string, via?: string) {
  const ok = imageIds.length ? await db.select({ id: libraryImages.id }).from(libraryImages).where(and(inArray(libraryImages.id, imageIds), eq(libraryImages.clientId, clientId), isNull(libraryImages.archivedAt))) : []
  if (!ok.length) return 0
  const existing = await db.select({ imageId: contentImages.imageId, featured: contentImages.featured, sort: contentImages.sort }).from(contentImages).where(eq(contentImages.itemId, itemId))
  let sort = Math.max(0, ...existing.map((e) => e.sort)), featured = existing.some((e) => e.featured), n = 0
  const fresh = imageIds.filter((id) => ok.some((o) => o.id === id) && !existing.some((e) => e.imageId === id))
  for (const imageId of fresh) {
    const img = await db.query.libraryImages.findFirst({ where: eq(libraryImages.id, imageId), columns: { altText: true, originalName: true, description: true } })
    const added = await db.insert(contentImages).values({ itemId, imageId, altText: img?.altText ?? null, featured: !featured, sort: ++sort }).onConflictDoNothing().returning({ id: contentImages.id })
    if (added.length) { n++; await logEvent(db, { itemId, type: 'image_added', byUser: by, via, note: img?.originalName || img?.description || null }) }
    featured = true
  }
  return n
}

const STOP = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for', 'from', 'how', 'in', 'is', 'it', 'its', 'of', 'on', 'or', 'our', 'the', 'this', 'to', 'vs', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you', 'your'])
// words without case, punctuation, common little words or a plural "s"
function tokens(text: string | null | undefined) {
  return String(text ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
}

export type ImagePick = { id: string; name: string; alt: string | null; tags: string[]; score: number }

// the client's photos whose tags best match what the deliverable is about. A tag counts when every word of it is in the
// keyword (worth 3), the H1 or title (2), or a heading or the post copy (1); multi-word tags count for more. Alt text
// and descriptions that share keyword or H1 words add a little. Photos below `min` are left out, so an off-topic
// photo is never picked just to fill the space; ties go to photos used less often, then the newest.
export async function pickImages(clientId: string, about: { keyword?: string | null; h1?: string | null; title?: string | null; headings?: string[]; body?: string | null }, max: number, min = 2): Promise<ImagePick[]> {
  const weight = new Map<string, number>()
  const add = (text: string | null | undefined, w: number) => { for (const t of tokens(text)) weight.set(t, Math.max(weight.get(t) ?? 0, w)) }
  add(about.keyword, 3); add(about.h1, 2); add(about.title, 2); for (const h of about.headings ?? []) add(h, 1); add(about.body, 1)
  if (!weight.size) return []

  const photos = await db.select({ id: libraryImages.id, alt: libraryImages.altText, description: libraryImages.description, name: libraryImages.originalName, createdAt: libraryImages.createdAt,
    uses: sql<number>`(select count(*)::int from ${contentImages} where ${contentImages.imageId} = ${libraryImages.id})` })
    .from(libraryImages).where(and(eq(libraryImages.clientId, clientId), isNull(libraryImages.archivedAt)))
  if (!photos.length) return []
  const tagRows = await db.select({ imageId: libraryImageTags.imageId, name: imageTags.name }).from(libraryImageTags).innerJoin(imageTags, eq(imageTags.id, libraryImageTags.tagId))
    .where(eq(imageTags.clientId, clientId))
  const tagsOf = new Map<string, string[]>()
  for (const r of tagRows) tagsOf.set(r.imageId, [...(tagsOf.get(r.imageId) ?? []), r.name])

  const scored = photos.map((p) => {
    const matched: string[] = []
    let score = 0
    for (const tag of tagsOf.get(p.id) ?? []) {
      const ts = tokens(tag)
      if (!ts.length || !ts.every((t) => weight.has(t))) continue
      matched.push(tag)
      score += Math.min(...ts.map((t) => weight.get(t)!)) * ts.length
    }
    const words = new Set(tokens(`${p.alt ?? ''} ${p.description ?? ''}`))
    score += Math.min(1.5, [...words].filter((w) => (weight.get(w) ?? 0) >= 2).length * 0.5)
    return { id: p.id, name: p.name || p.description || 'photo', alt: p.alt || p.description || null, tags: matched, score, uses: p.uses, at: p.createdAt.getTime() }
  })
  return scored.filter((p) => p.score >= min && p.tags.length)
    .sort((a, b) => b.score - a.score || a.uses - b.uses || b.at - a.at)
    .slice(0, max).map(({ id, name, alt, tags, score }) => ({ id, name, alt, tags, score }))
}

// how many photos a deliverable gets when they're chosen for it
export const IMAGES_FOR = (kind: string) => (kind === 'gbp' ? 1 : kind === 'blog' ? 3 : 2)

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
// a deliverable lost its featured photo: the first of its others becomes featured
export async function promoteFeatured(tx: Tx | typeof db, itemId: string) {
  const [first] = await tx.select({ id: contentImages.id }).from(contentImages).where(eq(contentImages.itemId, itemId)).orderBy(asc(contentImages.sort), asc(contentImages.createdAt)).limit(1)
  if (first) await tx.update(contentImages).set({ featured: true }).where(eq(contentImages.id, first.id))
}
// deleting a library photo (the Images tab and the connector): it comes off every deliverable that used it, then it's
// archived (the file is kept, and it's left out of the library everywhere)
export async function archiveLibraryImage(id: string) {
  await db.transaction(async (tx) => {
    const uses = await tx.select({ itemId: contentImages.itemId, featured: contentImages.featured }).from(contentImages).where(eq(contentImages.imageId, id))
    await tx.delete(contentImages).where(eq(contentImages.imageId, id))
    for (const u of uses.filter((x) => x.featured)) await promoteFeatured(tx, u.itemId)
    await tx.update(libraryImages).set({ archivedAt: new Date() }).where(eq(libraryImages.id, id))
  })
}
