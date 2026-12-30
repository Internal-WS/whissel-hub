// The image library's files: checked by their bytes, big photos shrunk to 2000px and turned into WebP (GIFs kept as
// they are), plus a ~600px JPEG preview. Stored under library/<clientId>/ (src/lib/storage.ts: the server's disk or S3),
// each with a row in `files`, and served by src/app/media/library/[client]/[file]/route.ts to signed-in people only.
// Used by the hub and the scripts, so nothing here may need Next.js.
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { isItemId } from './media'
import { and, eq, max, sql } from 'drizzle-orm'
import { imageTags } from '../db/schema'
import { putFile, type Db } from './files'

export const MAX_BYTES = 25 * 1024 * 1024
export const MAX_FILES = 50
const LONGEST = 2000, PREVIEW = 600

export const libraryKey = (clientId: string, file: string) => `library/${clientId}/${file}`
export const libraryUrl = (clientId: string, file: string) => `/media/library/${clientId}/${file}`
export const isLibraryFile = (v: string) => /^[0-9a-f-]{36}(-preview)?\.(webp|gif|jpg)$/.test(v)
export const LIBRARY_TYPES: Record<string, string> = { webp: 'image/webp', gif: 'image/gif', jpg: 'image/jpeg' }

// what the bytes really are (never the name or the browser's claim). No SVG.
export function sniff(b: Buffer): 'jpeg' | 'png' | 'webp' | 'gif' | 'avif' | null {
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  if (/^GIF8[79]a$/.test(b.toString('ascii', 0, 6))) return 'gif'
  if (b.toString('ascii', 4, 8) === 'ftyp' && /^(avif|avis)$/.test(b.toString('ascii', 8, 12))) return 'avif'
  return null
}

export class ImageError extends Error {}
// the hash of a file as it came in (library_images.content_sha256): two uploads of the same file have the same one
export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex')
// a file name that's safe to show and store: no folders, control characters or odd spacing
export const cleanFileName = (name: string | null | undefined) =>
  (name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 200) || 'image'

export type SavedFile = {
  fileName: string; previewName: string; width: number | null; height: number | null; sizeBytes: number; fileId: string; previewFileId: string
  contentSha256: string
}

// check, shrink, convert and store one photo and its preview; throws ImageError with a short reason the person can read
export async function saveLibraryFile(db: Db, clientId: string, input: Buffer, meta: { uploadedBy?: string | null; originalName?: string | null } = {}): Promise<SavedFile> {
  if (!isItemId(clientId)) throw new ImageError('bad client')
  if (input.length > MAX_BYTES) throw new ImageError('over 25 MB')
  const kind = sniff(input)
  if (!kind) throw new ImageError('not a JPEG, PNG, WebP, GIF or AVIF photo')
  const id = randomUUID()
  let out: Buffer, ext: 'webp' | 'gif', width: number | null = null, height: number | null = null
  try {
    if (kind === 'gif') {
      out = input; ext = 'gif'
      const m = await sharp(input).metadata(); width = m.width ?? null; height = m.pageHeight ?? m.height ?? null
    } else {
      const r = await sharp(input, { limitInputPixels: 100_000_000 }).rotate().resize({ width: LONGEST, height: LONGEST, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 }).toBuffer({ resolveWithObject: true })
      out = r.data; ext = 'webp'; width = r.info.width; height = r.info.height
    }
  } catch { throw new ImageError('the file is damaged or can’t be read') }
  const preview = await sharp(input, { animated: false }).rotate().resize({ width: PREVIEW, height: PREVIEW, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#1a1a1a' }).jpeg({ quality: 78 }).toBuffer().catch(() => { throw new ImageError('couldn’t make a preview') })
  const fileName = `${id}.${ext}`, previewName = `${id}-preview.jpg`, owner = { clientId, uploadedBy: meta.uploadedBy ?? null }
  const fileId = await putFile(db, { key: libraryKey(clientId, fileName), body: out, contentType: LIBRARY_TYPES[ext], purpose: 'library', originalName: meta.originalName ?? null, ...owner })
  const previewFileId = await putFile(db, { key: libraryKey(clientId, previewName), body: preview, contentType: 'image/jpeg', purpose: 'library_preview', ...owner })
  return { fileName, previewName, width, height, sizeBytes: out.length, fileId, previewFileId, contentSha256: sha256(input) }
}

// a tag by name for this client, made if it doesn't exist yet (names match without caring about case)
export async function libraryTagId(db: Db, clientId: string, name: string) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60)
  const find = () => db.select({ id: imageTags.id }).from(imageTags).where(and(eq(imageTags.clientId, clientId), sql`lower(${imageTags.name}) = lower(${clean})`))
  const have = await find()
  if (have[0]) return have[0].id
  const [{ n }] = await db.select({ n: max(imageTags.sort) }).from(imageTags).where(eq(imageTags.clientId, clientId))
  const [row] = await db.insert(imageTags).values({ clientId, name: clean, sort: (n ?? 0) + 1 }).onConflictDoNothing().returning({ id: imageTags.id })
  return row?.id ?? (await find())[0].id
}
