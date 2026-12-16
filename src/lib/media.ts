// Images from the deliverables' Google Docs, stored under images/<itemId>/ (src/lib/storage.ts: the server's disk or S3),
// each with a row in `files`. Saved by the doc import (src/jobs/docs.ts) and served to signed-in people by
// src/app/media/[item]/[file]/route.ts. Imports nothing that only works inside Next.js, because the nightly job uses it too.
import { eq } from 'drizzle-orm'
import { contentItems } from '../db/schema'
import { storage } from './storage'
import { putFile, type Db } from './files'

export const imageKey = (itemId: string, file: string) => `images/${itemId}/${file}`
export const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const MAX = 15 * 1024 * 1024

export const isItemId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export const isImageFile = (v: string) => /^[\w.-]{1,120}\.(png|jpg|gif|webp)$/.test(v) && !v.startsWith('.')

// download one image (unless it's already saved under that name); returns the address the hub serves it at
export async function saveImage(db: Db, itemId: string, name: string, url: string) {
  if (!isItemId(itemId)) throw new Error('bad deliverable id')
  if (!/^https:\/\//i.test(url)) throw new Error('only https images are downloaded')
  const base = name.replace(/[^\w.-]/g, '_').replace(/^\.+/, '').slice(0, 100) || 'image'
  const have = (await storage().list(`images/${itemId}`)).map((k) => k.split('/').pop()!).find((f) => f.slice(0, f.lastIndexOf('.')) === base && isImageFile(f))
  if (have) return `/media/${itemId}/${have}`
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; WhisselHub/1.0)' } })
  if (!r.ok) throw new Error(`image download failed (${r.status})`)
  const type = (r.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase(), ext = EXT[type]
  if (!ext) throw new Error(`not a supported image type (${r.headers.get('content-type')})`)
  const bytes = Buffer.from(await r.arrayBuffer())
  if (bytes.length > MAX) throw new Error('image is over 15 MB')
  const item = await db.query.contentItems.findFirst({ where: eq(contentItems.id, itemId), columns: { clientId: true } })
  await putFile(db, { key: imageKey(itemId, `${base}.${ext}`), body: bytes, contentType: IMAGE_TYPES[ext], purpose: 'doc_image', clientId: item?.clientId ?? null })
  return `/media/${itemId}/${base}.${ext}`
}

// an image from a Google Doc (its contentUri works for about 30 minutes)
export const saveDocImage = (db: Db, itemId: string, objectId: string, uri: string) => saveImage(db, itemId, objectId, uri)
