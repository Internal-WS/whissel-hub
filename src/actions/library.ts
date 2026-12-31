'use server'
// The image library: uploads (team and client), tags, photo details and deliverable images.
// Every action checks who's asking first: for the team, page access (the library needs Image library: Edit, or the
// Marketing Hub, whose Images tab is the same library; a deliverable's images need Edit on the deliverable or the library);
// for client uploads and edits, portal membership.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentImages, contentItems, imageTags, libraryImages, libraryImageTags } from '@/db/schema'
import { requireAgency, requireSuperAdmin, requireUser, can, itemRights, type Me } from '@/lib/perm'
import { isMkt } from '@/lib/format'
import { ImageError, libraryTagId, libraryUrl, saveLibraryFile } from '@/lib/library'
import { logEvent } from '@/lib/events'
import { archiveLibraryImage, attachLibraryImages, promoteFeatured } from '@/lib/imageMatch'
import { driveRun, folderIdOf, startDriveImport } from '@/lib/driveImport'
import { liveRun, startLiveRun } from '@/lib/liveImagesRun'
import { audit } from '@/lib/audit'

const tagId = (clientId: string, name: string) => libraryTagId(db, clientId, name)

type Who = { me: Awaited<ReturnType<typeof requireUser>>; team: boolean }
const fail = (why: string) => ({ ok: false as const, why })

// the team, or someone with a portal login for this client
async function access(clientId: string): Promise<Who> {
  const me = await requireUser()
  if (me.agencyRole) { libraryRight(me); return { me, team: true } }
  if (!me.memberships.some((m) => m.clientId === clientId)) throw new Error('You can’t change this client’s photos.')
  return { me, team: false }
}
async function photoOf(id: string) {
  const img = await db.query.libraryImages.findFirst({ where: and(eq(libraryImages.id, id), isNull(libraryImages.archivedAt)) })
  if (!img) throw new Error('That photo was deleted.')
  return img
}
// a client may only change photos they uploaded themselves
async function canEdit(id: string) {
  const img = await photoOf(id), who = await access(img.clientId)
  if (!who.team && !(img.fromClient && img.uploadedBy === who.me.id)) throw new Error('You can only change photos you added.')
  return { img, ...who }
}
// the team's side of the library
function libraryRight(me: Me) {
  if (!can(me, 'images', 'edit') && !can(me, 'marketing', 'edit')) throw new Error('Changing the image library needs Image library: Edit.')
}
async function libraryEditor() {
  const me = await requireAgency()
  libraryRight(me)
  return me
}
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '') || null

// one photo per call, so the page can show progress and big batches don't hit the size limit
export async function uploadPhoto(clientId: string, fd: FormData) {
  try {
    const who = await access(clientId)
    const file = fd.get('file'), itemId = typeof fd.get('itemId') === 'string' ? String(fd.get('itemId')) : null
    if (!(file instanceof File) || !file.size) return fail('no file')
    if (itemId && !who.team) return fail('not allowed')
    if (itemId && (await itemEditor(itemId)).it.clientId !== clientId) return fail('not allowed')
    const bytes = Buffer.from(await file.arrayBuffer())
    const name = (file.name || 'photo').replace(/[\\/]/g, '_').slice(0, 200)
    const saved = await saveLibraryFile(db, clientId, bytes, { uploadedBy: who.me.id, originalName: name })
    const [img] = await db.insert(libraryImages).values({
      clientId, ...saved, originalName: name, description: clean(fd.get('note'), 500), fromClient: !who.team, uploadedBy: who.me.id,
    }).returning({ id: libraryImages.id })
    if (itemId) await attachLibraryImages(itemId, clientId, [img.id], who.me.id)
    return { ok: true as const, id: img.id, full: libraryUrl(clientId, saved.fileName) }
  } catch (e) {
    return fail(e instanceof ImageError ? e.message : e instanceof Error && /Body exceeded/i.test(e.message) ? 'over 25 MB' : e instanceof Error ? e.message : 'couldn’t be saved')
  }
}

export async function updatePhoto(id: string, field: 'description' | 'altText', value: string) {
  await canEdit(id)
  await db.update(libraryImages).set({ [field]: clean(value, field === 'altText' ? 250 : 1000) }).where(eq(libraryImages.id, id))
  return { ok: true as const }
}

// deleted from the hub (the file stays on disk)
export async function deletePhoto(id: string) {
  await canEdit(id)
  await archiveLibraryImage(id)
  return { ok: true as const }
}

// ── tags (team only)
async function teamClientOfImages(ids: string[]) {
  await libraryEditor()
  const rows = await db.select({ clientId: libraryImages.clientId }).from(libraryImages).where(inArray(libraryImages.id, ids))
  const set = new Set(rows.map((r) => r.clientId))
  if (rows.length !== ids.length || set.size !== 1) throw new Error('Those photos aren’t from one client.')
  return [...set][0]
}
async function teamTag(id: string) {
  await libraryEditor()
  const t = await db.query.imageTags.findFirst({ where: eq(imageTags.id, id) })
  if (!t) throw new Error('That tag was deleted.')
  return t
}

// add or take off one tag on every photo given
export async function setTag(imageIds: string[], tag: string, on: boolean) {
  if (!imageIds.length || imageIds.length > 500) return { ok: true as const }
  const clientId = await teamClientOfImages(imageIds), t = await teamTag(tag)
  if (t.clientId !== clientId) throw new Error('That tag belongs to another client.')
  if (on) await db.insert(libraryImageTags).values(imageIds.map((imageId) => ({ imageId, tagId: tag }))).onConflictDoNothing()
  else await db.delete(libraryImageTags).where(and(eq(libraryImageTags.tagId, tag), inArray(libraryImageTags.imageId, imageIds)))
  return { ok: true as const }
}

export async function addTagToPhoto(imageId: string, name: string) {
  const clientId = await teamClientOfImages([imageId])
  if (!clean(name, 60)) return { ok: true as const }
  await db.insert(libraryImageTags).values({ imageId, tagId: await tagId(clientId, name) }).onConflictDoNothing()
  return { ok: true as const }
}

// several at once: one per line, or separated by commas
export async function addTags(clientId: string, text: string) {
  await libraryEditor()
  const names = [...new Set(text.split(/[\n,]/).map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 100)
  for (const n of names) await tagId(clientId, n)
  return { ok: true as const, added: names.length }
}

export async function renameTag(id: string, name: string) {
  const t = await teamTag(id), n = clean(name, 60)
  if (!n) return fail('A tag needs a name.')
  const clash = await db.select({ id: imageTags.id }).from(imageTags).where(and(eq(imageTags.clientId, t.clientId), sql`lower(${imageTags.name}) = lower(${n})`))
  if (clash.some((c) => c.id !== id)) return fail(`There’s already a tag called “${n}”. Merge them instead.`)
  await db.update(imageTags).set({ name: n }).where(eq(imageTags.id, id))
  return { ok: true as const }
}

// the photos keep everything else; only the tags go
export async function deleteTags(ids: string[]) {
  await libraryEditor()
  if (ids.length) await db.delete(imageTags).where(inArray(imageTags.id, ids))
  return { ok: true as const }
}

export async function mergeTags(ids: string[], into: string) {
  const target = await teamTag(into)
  const from = ids.filter((i) => i !== into)
  if (!from.length) return { ok: true as const }
  const tags = await db.select({ id: imageTags.id, clientId: imageTags.clientId }).from(imageTags).where(inArray(imageTags.id, from))
  if (tags.some((t) => t.clientId !== target.clientId)) throw new Error('Those tags belong to another client.')
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into library_image_tags (image_id, tag_id) select distinct image_id, ${into}::uuid from library_image_tags where tag_id in ${from} on conflict do nothing`)
    await tx.delete(imageTags).where(inArray(imageTags.id, from))
  })
  return { ok: true as const }
}

// ── a deliverable's images (team only)
// a deliverable's images: whoever may edit the deliverable, or the library (Image library: Edit; Marketing Hub for marketing)
async function itemEditor(itemId: string) {
  const me = await requireAgency()
  const it = /^[0-9a-f-]{36}$/i.test(itemId) ? await db.query.contentItems.findFirst({ where: eq(contentItems.id, itemId), columns: { id: true, clientId: true, kind: true, status: true } }) : undefined
  if (!it) throw new Error('That deliverable was deleted.')
  const r = itemRights(me, it.kind, it.status)
  if (!r.open || !(r.edit || can(me, isMkt(it.kind) ? 'marketing' : 'images', 'edit'))) throw new Error('You can’t change this deliverable’s images.')
  return { me, it }
}
export async function attachImages(itemId: string, imageIds: string[]) {
  const { it, me } = await itemEditor(itemId)
  await attachLibraryImages(itemId, it.clientId, imageIds.slice(0, 100), me.id)
  return { ok: true as const }
}

async function teamUse(id: string) {
  await requireAgency()
  const u = await db.query.contentImages.findFirst({ where: eq(contentImages.id, id) })
  if (!u) throw new Error('That image was already removed.')
  await itemEditor(u.itemId)
  return u
}
export async function setUseAlt(id: string, alt: string) {
  const u = await teamUse(id), a = clean(alt, 250)
  await db.update(contentImages).set({ altText: a }).where(eq(contentImages.id, id))
  // the library keeps the first alt text written, as a starting point for the next use
  if (a) await db.update(libraryImages).set({ altText: a }).where(and(eq(libraryImages.id, u.imageId), isNull(libraryImages.altText)))
  return { ok: true as const }
}
export async function makeFeatured(id: string) {
  const u = await teamUse(id)
  await db.transaction(async (tx) => {
    await tx.update(contentImages).set({ featured: false }).where(eq(contentImages.itemId, u.itemId))
    await tx.update(contentImages).set({ featured: true }).where(eq(contentImages.id, id))
  })
  return { ok: true as const }
}
export async function removeUse(id: string) {
  const u = await teamUse(id), me = await requireAgency()
  const img = await db.query.libraryImages.findFirst({ where: eq(libraryImages.id, u.imageId), columns: { originalName: true, description: true } })
  await db.transaction(async (tx) => {
    await tx.delete(contentImages).where(eq(contentImages.id, id))
    if (u.featured) await promoteFeatured(tx, u.itemId)
    await logEvent(tx, { itemId: u.itemId, type: 'image_removed', byUser: me.id, note: img?.originalName || img?.description || null })
  })
  return { ok: true as const }
}

// the library for the deliverable's "Choose from library" picker
export async function pickerLibrary(itemId: string) {
  const { it, me } = await itemEditor(itemId)
  const { loadLibrary } = await import('@/lib/libraryData')
  return loadLibrary(it.clientId, { team: true, meId: me.id })
}

// the same, by client (the article editor, which also works before the deliverable is saved)
export async function pickerLibraryFor(clientId: string) {
  const me = await requireAgency()
  // the article editor: whoever writes or checks deliverables, or sees the library
  if (!can(me, 'images') && !(['content', 'gbp', 'qa', 'marketing'] as const).some((p) => can(me, p, 'edit'))) throw new Error('You can’t open this client’s image library.')
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error('bad client')
  const { loadLibrary } = await import('@/lib/libraryData')
  return loadLibrary(clientId, { team: true, meId: me.id })
}

// "Import from Google Drive" (super admins): copies a Drive folder's photos into the client's library in the background
// (src/lib/driveImport.ts); the page follows it with driveImportStatus
export async function importFromDrive(clientId: string, link: string) {
  const me = await requireSuperAdmin()
  const folder = folderIdOf(String(link ?? '').slice(0, 500))
  if (!folder) return fail('That isn’t a Google Drive folder link.')
  if (!(await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { id: true } }))) return fail('That client no longer exists.')
  if (!startDriveImport(clientId, folder, me.id)) return fail('An import is already running for this client.')
  return { ok: true as const }
}
export async function driveImportStatus(clientId: string) {
  await requireSuperAdmin()
  return driveRun(clientId)
}

// Agency Hub → "Photos from live pages" (super admins): live deliverables with no photo get the photos from their own live
// page, in the background (src/lib/liveImagesRun.ts); a preview first reads the pages and saves nothing
export async function startLivePhotos(clientId: string, kinds: 'blog' | 'all', write: boolean) {
  const me = await requireSuperAdmin()
  let scope = 'every client'
  if (clientId) {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { name: true } })
    if (!c) return fail('That client no longer exists.')
    scope = c.name
  }
  const kindList = kinds === 'all' ? ['all'] : ['blog']
  if (!startLiveRun({ clientId: clientId || null, scope: `${scope}, ${kinds === 'all' ? 'all live pages' : 'live blogs'}`, kinds: kindList, write: !!write, by: me.id, byName: me.name || me.username }))
    return fail('A run is already going. Wait for it to finish.')
  await audit(me, write ? 'live_photos.start' : 'live_photos.preview', null, { client: scope, kinds })
  return { ok: true as const }
}
export async function livePhotosStatus() {
  await requireSuperAdmin()
  return liveRun()
}
