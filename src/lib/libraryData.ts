// What the Images tab, the portal library and the deliverable picker show. Clients get their own client's photos
// only, without tags management, "Used in" or who on the team added what.
import 'server-only'
import { and, asc, count, desc, eq, exists, inArray, isNull, not } from 'drizzle-orm'
import { db } from '@/db'
import { contentImages, contentItems, imageTags, libraryImages, libraryImageTags, users } from '@/db/schema'
import { libraryUrl } from '@/lib/library'
import { itemHref, itemName, monthLabel } from '@/lib/seo'
import { VISIBLE } from '@/lib/portal'

export type LibTag = { id: string; name: string; count: number }
export type LibPhoto = {
  id: string; preview: string; full: string; alt: string; description: string; originalName: string
  fromClient: boolean; addedBy: string; createdAt: string; width: number | null; height: number | null; size: number | null
  tagIds: string[]; mine: boolean; uses: { id: string; name: string; href: string }[]
}
export type LibraryData = { clientId: string; photos: LibPhoto[]; tags: LibTag[]; team: boolean }

// readOnly: a team member with Image library: View (sees everything, changes nothing)
export async function loadLibrary(clientId: string, opts: { team: boolean; meId: string; portalSlug?: string; readOnly?: boolean }): Promise<LibraryData> {
  const rows = await db.select({ i: libraryImages, by: users.name, byEmail: users.email }).from(libraryImages).leftJoin(users, eq(users.id, libraryImages.uploadedBy))
    .where(and(eq(libraryImages.clientId, clientId), isNull(libraryImages.archivedAt))).orderBy(desc(libraryImages.createdAt))
  const ids = rows.map((r) => r.i.id)
  const [tags, links, uses] = await Promise.all([
    db.select().from(imageTags).where(eq(imageTags.clientId, clientId)).orderBy(asc(imageTags.sort), asc(imageTags.name)),
    ids.length ? db.select().from(libraryImageTags).where(inArray(libraryImageTags.imageId, ids)) : [],
    opts.team && ids.length ? db.select({ imageId: contentImages.imageId, id: contentItems.id, kind: contentItems.kind, slot: contentItems.slot, period: contentItems.period, keyword: contentItems.keyword, title: contentItems.title })
      .from(contentImages).innerJoin(contentItems, eq(contentItems.id, contentImages.itemId)).where(inArray(contentImages.imageId, ids)) : [],
  ])
  const photos: LibPhoto[] = rows.map(({ i, by, byEmail }) => ({
    id: i.id, preview: libraryUrl(clientId, i.previewName), full: libraryUrl(clientId, i.fileName), alt: i.altText ?? '', description: i.description ?? '',
    originalName: i.originalName ?? '', fromClient: i.fromClient,
    addedBy: i.fromClient ? 'Added by the client' : `Added by Whissel${opts.team && (by || byEmail) ? ` · ${by || byEmail}` : ''}`,
    createdAt: i.createdAt.toISOString(), width: i.width, height: i.height, size: i.sizeBytes,
    tagIds: opts.team ? links.filter((l) => l.imageId === i.id).map((l) => l.tagId) : [],
    mine: opts.team ? !opts.readOnly : i.fromClient && i.uploadedBy === opts.meId,
    uses: uses.filter((u) => u.imageId === i.id).map((u) => ({ id: u.id, name: `${itemName(u)} · ${monthLabel(u.period)}`, href: itemHref(u) })),
  }))
  return {
    clientId, team: opts.team, photos,
    tags: opts.team ? tags.map((t) => ({ id: t.id, name: t.name, count: links.filter((l) => l.tagId === t.id).length })) : [],
  }
}

// client uploads nobody has tagged yet, for the red count on the Images tab
export async function newFromClientCount(clientId: string) {
  const [r] = await db.select({ n: count() }).from(libraryImages).where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.fromClient, true), isNull(libraryImages.archivedAt),
    not(exists(db.select({ x: libraryImageTags.tagId }).from(libraryImageTags).where(eq(libraryImageTags.imageId, libraryImages.id))))))
  return r?.n ?? 0
}

export type ItemImage = { useId: string; imageId: string; preview: string; full: string; alt: string; featured: boolean }
// the images on one deliverable, featured first
export async function itemImages(itemId: string, clientId: string, forClient = false): Promise<ItemImage[]> {
  const rows = await db.select({ u: contentImages, i: libraryImages, status: contentItems.status }).from(contentImages)
    .innerJoin(libraryImages, eq(libraryImages.id, contentImages.imageId)).innerJoin(contentItems, eq(contentItems.id, contentImages.itemId))
    .where(and(eq(contentImages.itemId, itemId), eq(libraryImages.clientId, clientId), isNull(libraryImages.archivedAt), forClient ? inArray(contentItems.status, VISIBLE) : undefined))
    .orderBy(desc(contentImages.featured), asc(contentImages.sort))
  return rows.map(({ u, i }) => ({ useId: u.id, imageId: i.id, preview: libraryUrl(clientId, i.previewName), full: libraryUrl(clientId, i.fileName), alt: u.altText ?? '', featured: u.featured }))
}
