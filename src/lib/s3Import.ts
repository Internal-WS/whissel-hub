// Bulk import of photos from an S3 bucket (Amazon S3, or anything that speaks S3: R2, Backblaze, Wasabi...) into
// clients' image libraries: `pnpm library:import` (scripts/library-import.ts). Each photo goes through the same steps as
// an upload (src/lib/library.ts: type checked by its bytes, shrunk to WebP, stored in the hub's own storage), gets the
// names of the folders it sits in as tags, and is remembered in library_images.source_ref ('s3:<bucket>/<key>') so a
// second run skips it. An exact copy already in the client's library (content_sha256) is skipped too.
// The source bucket's keys are separate from the hub's own storage: LIBRARY_IMPORT_S3_* in .env (or the usual AWS
// credentials when those aren't set). Plain module (no server-only): the script and the tests use it.
import { and, eq, isNull } from 'drizzle-orm'
import { libraryImages, libraryImageTags } from '../db/schema'
import type { Db } from './files'
import { ImageError, MAX_BYTES, cleanFileName, libraryTagId, saveLibraryFile, sha256 } from './library'

export type SourceFile = { key: string; size: number }
export type Source = {
  label: string // s3://bucket/prefix, for messages
  list(): AsyncIterable<SourceFile>
  get(key: string): Promise<Buffer>
}

// the extensions worth trying (the bytes decide in the end); HEIC is listed so it's reported, not silently left out
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i
const SKIP_TAGS = /^(new folder|photos?|images?|pictures?|pics?|untitled folder|uploads?|originals?)$/i

export function parseS3Url(from: string) {
  const m = /^s3:\/\/([a-z0-9][a-z0-9.\-_]{1,62})(?:\/(.*))?$/i.exec(from.trim())
  if (!m) throw new Error('--from must look like s3://bucket or s3://bucket/folder/')
  const prefix = (m[2] ?? '').replace(/^\/+/, '')
  return { bucket: m[1], prefix: prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix }
}

// the source bucket through the AWS SDK; settings from LIBRARY_IMPORT_S3_* (never printed)
export async function s3Source(from: string, env: Record<string, string | undefined> = process.env): Promise<Source> {
  const { bucket, prefix } = parseS3Url(from)
  const { S3Client, ListObjectsV2Command, GetObjectCommand } = await import('@aws-sdk/client-s3')
  const id = env.LIBRARY_IMPORT_S3_ACCESS_KEY_ID, secret = env.LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY
  if (!!id !== !!secret) throw new Error('Set both LIBRARY_IMPORT_S3_ACCESS_KEY_ID and LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY, or neither.')
  const client = new S3Client({
    region: env.LIBRARY_IMPORT_S3_REGION || env.AWS_REGION || 'us-east-1',
    ...(env.LIBRARY_IMPORT_S3_ENDPOINT ? { endpoint: env.LIBRARY_IMPORT_S3_ENDPOINT } : {}),
    forcePathStyle: env.LIBRARY_IMPORT_S3_FORCE_PATH_STYLE === 'true',
    ...(id && secret ? { credentials: { accessKeyId: id, secretAccessKey: secret } } : {}),
  })
  return {
    label: `s3://${bucket}/${prefix}`,
    async *list() {
      let token: string | undefined
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix || undefined, ContinuationToken: token }))
        for (const o of page.Contents ?? []) if (o.Key && !o.Key.endsWith('/')) yield { key: o.Key, size: o.Size ?? 0 }
        token = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (token)
    },
    async get(key) {
      const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!r.Body) throw new ImageError('the bucket sent an empty file')
      const bytes = Buffer.from(await r.Body.transformToByteArray())
      if (bytes.length > MAX_BYTES) throw new ImageError('over 25 MB')
      return bytes
    },
  }
}

export type ImportOptions = {
  write: boolean
  clientId?: string // everything goes to this client
  clientFor?: (folder: string) => Promise<string | null> // or: the first folder under --from names the client
  prefix: string // the folder --from points at (taken off keys for tags)
  byUserId: string | null
  tags?: string[] // put on every photo
  folderTags?: boolean // folder names as tags (default yes)
  limit?: number
  log?: (line: string) => void
}
export type ImportResult = {
  found: number; added: number; already: number; copies: number; wouldAdd: number
  failed: { key: string; why: string }[]; noClient: string[]
}

const tagsOf = (folders: string[], extra: string[]) =>
  [...new Map([...folders, ...extra].map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p && !SKIP_TAGS.test(p)).map((p) => [p.toLowerCase(), p.slice(0, 60)])).values()]

export async function importFromSource(db: Db, source: Source, bucket: string, o: ImportOptions): Promise<ImportResult> {
  const r: ImportResult = { found: 0, added: 0, already: 0, copies: 0, wouldAdd: 0, failed: [], noClient: [] }
  const log = o.log ?? (() => {})
  const clients = new Map<string, string | null>()
  for await (const f of source.list()) {
    if (o.limit && r.found >= o.limit) break
    if (!IMAGE_EXT.test(f.key)) continue
    r.found++
    const rel = f.key.startsWith(o.prefix) ? f.key.slice(o.prefix.length) : f.key
    let folders = rel.split('/').slice(0, -1)
    let clientId = o.clientId ?? null
    if (!clientId && o.clientFor) {
      const top = folders[0]
      if (!top) { r.noClient.push(f.key); continue }
      if (!clients.has(top)) clients.set(top, await o.clientFor(top))
      clientId = clients.get(top) ?? null
      folders = folders.slice(1)
      if (!clientId) { r.noClient.push(f.key); continue }
    }
    if (!clientId) throw new Error('No client to import into.')
    if (f.size > MAX_BYTES) { r.failed.push({ key: f.key, why: 'over 25 MB' }); continue }
    if (/\.(heic|heif)$/i.test(f.key)) { r.failed.push({ key: f.key, why: 'HEIC (iPhone) photo: the library can’t read it; export it as JPEG' }); continue }
    const ref = `s3:${bucket}/${f.key}`.slice(0, 1000)
    const [have] = await db.select({ id: libraryImages.id }).from(libraryImages).where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.sourceRef, ref))).limit(1)
    if (have) { r.already++; continue }
    if (!o.write) { r.wouldAdd++; continue }
    try {
      const bytes = await source.get(f.key)
      const hash = sha256(bytes)
      const [copy] = await db.select({ id: libraryImages.id }).from(libraryImages)
        .where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.contentSha256, hash), isNull(libraryImages.archivedAt))).limit(1)
      if (copy) { r.copies++; continue }
      const name = cleanFileName(rel.split('/').pop())
      const saved = await saveLibraryFile(db, clientId, bytes, { uploadedBy: o.byUserId, originalName: name })
      const [img] = await db.insert(libraryImages).values({ clientId, ...saved, originalName: name, uploadedBy: o.byUserId, sourceRef: ref })
        .onConflictDoNothing().returning({ id: libraryImages.id })
      if (!img) { r.already++; continue }
      for (const t of tagsOf(o.folderTags === false ? [] : folders, o.tags ?? [])) {
        await db.insert(libraryImageTags).values({ imageId: img.id, tagId: await libraryTagId(db, clientId, t) }).onConflictDoNothing()
      }
      r.added++
      if (r.added % 25 === 0) log(`  ${r.added} added so far…`)
    } catch (e) {
      r.failed.push({ key: f.key, why: e instanceof ImageError ? e.message : e instanceof Error ? e.message.slice(0, 200) : 'couldn’t be saved' })
    }
  }
  return r
}
