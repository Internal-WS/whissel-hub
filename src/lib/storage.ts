// Where uploaded files live: the server's disk (the default) or an Amazon S3 bucket. Set STORAGE_DRIVER=s3 and the S3_*
// settings in .env to switch; nothing else changes. Keys are the same in both, so moving is a straight copy
// (pnpm storage:to-s3):
//   library/<clientId>/<uuid>.webp and <uuid>-preview.jpg   image library (src/lib/library.ts)
//   images/<itemId>/<name>.<ext>                            images from Google Docs (src/lib/media.ts)
//   files/<clientId>/<uuid>.<ext>                           attachments on deliverables (src/lib/files.ts)
// Each stored file also has a row in the `files` table. Nothing is ever public: the hub checks who's asking, then
// serves the bytes itself (disk) or redirects to a link that works for a few minutes (S3).
// Plain Node only (no Next.js): the nightly job and the scripts use it too.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { S3Client } from '@aws-sdk/client-s3'

export type Driver = 'local' | 's3'
export const driver = (): Driver => (process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local')
export const uploadsDir = () => path.resolve(process.env.UPLOADS_DIR || 'storage')

// a key is folder/…/file with safe characters only: no "..", no leading slash, no hidden files.
// A prefix (for listing) may stop at the top folder.
const SEG = '\\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,159}'
export function checkKey(key: string, prefix = false) {
  if (!new RegExp(`^[a-z]+(${SEG}){${prefix ? 0 : 1},4}$`).test(key)) throw new Error(`bad storage key: ${key}`)
  return key
}

export type SignOptions = { contentType?: string; downloadName?: string; inline?: boolean }

interface Store {
  put(key: string, body: Buffer, contentType: string): Promise<void>
  get(key: string): Promise<Buffer | null>
  remove(key: string): Promise<void>
  list(prefix: string): Promise<string[]>
  signedUrl(key: string, opts: SignOptions): Promise<string | null> // null = no links on this driver (serve the bytes)
}

// ── the server's disk, under UPLOADS_DIR
const local: Store = {
  async put(key, body) {
    const file = localPath(key)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, body)
  },
  get: (key) => readFile(localPath(key)).catch(() => null),
  remove: (key) => rm(localPath(key), { force: true }),
  async list(prefix) {
    const dir = localPath(prefix.replace(/\/$/, ''), true)
    const names = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])
    return names.filter((d) => d.isFile()).map((d) => path.relative(uploadsDir(), path.join(d.parentPath, d.name)).split(path.sep).join('/'))
  },
  signedUrl: async () => null,
}
function localPath(key: string, prefix = false) {
  const root = uploadsDir(), file = path.resolve(root, ...checkKey(key, prefix).split('/'))
  if (!file.startsWith(root + path.sep)) throw new Error('bad storage key')
  return file
}

// ── Amazon S3 (or anything that speaks S3: set S3_ENDPOINT). Credentials come the usual AWS way: AWS_ACCESS_KEY_ID and
// AWS_SECRET_ACCESS_KEY in .env, or the server's IAM role. The SDK is loaded only when S3 is used.
let client: Promise<S3Client> | null = null
const bucket = () => { const b = process.env.S3_BUCKET; if (!b) throw new Error('STORAGE_DRIVER is s3 but S3_BUCKET is not set'); return b }
const s3Base = () => { const p = (process.env.S3_PREFIX ?? '').replace(/^\/+|\/+$/g, ''); return p ? `${p}/` : '' }
const s3Key = (key: string) => `${s3Base()}${checkKey(key)}`
function s3() {
  client ??= import('@aws-sdk/client-s3').then(({ S3Client }) => new S3Client({
    region: process.env.S3_REGION || process.env.AWS_REGION || 'ca-central-1',
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT } : {}),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  }))
  return client
}
const s3Store: Store = {
  async put(key, body, contentType) {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3')
    await (await s3()).send(new PutObjectCommand({ Bucket: bucket(), Key: s3Key(key), Body: body, ContentType: contentType }))
  },
  async get(key) {
    const { GetObjectCommand, NoSuchKey } = await import('@aws-sdk/client-s3')
    try {
      const r = await (await s3()).send(new GetObjectCommand({ Bucket: bucket(), Key: s3Key(key) }))
      return r.Body ? Buffer.from(await r.Body.transformToByteArray()) : null
    } catch (e) {
      if (e instanceof NoSuchKey || (e as { name?: string }).name === 'NoSuchKey') return null
      throw e
    }
  },
  async remove(key) {
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3')
    await (await s3()).send(new DeleteObjectCommand({ Bucket: bucket(), Key: s3Key(key) }))
  },
  async list(prefix) {
    const { ListObjectsV2Command } = await import('@aws-sdk/client-s3')
    const base = s3Base(), keys: string[] = []
    let token: string | undefined
    do {
      const r = await (await s3()).send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: `${base}${checkKey(prefix.replace(/\/$/, ''), true)}/`, ContinuationToken: token }))
      for (const o of r.Contents ?? []) if (o.Key) keys.push(o.Key.slice(base.length))
      token = r.IsTruncated ? r.NextContinuationToken : undefined
    } while (token)
    return keys
  },
  async signedUrl(key, opts) {
    if (process.env.S3_SERVE === 'proxy') return null
    const [{ GetObjectCommand }, { getSignedUrl }] = await Promise.all([import('@aws-sdk/client-s3'), import('@aws-sdk/s3-request-presigner')])
    const disposition = `${opts.inline ? 'inline' : 'attachment'}${opts.downloadName ? `; filename*=UTF-8''${encodeURIComponent(opts.downloadName)}` : ''}`
    return getSignedUrl(await s3(), new GetObjectCommand({
      Bucket: bucket(), Key: s3Key(key), ResponseContentDisposition: disposition, ...(opts.contentType ? { ResponseContentType: opts.contentType } : {}),
    }), { expiresIn: 15 * 60 })
  },
}

export const storage = (): Store => (driver() === 's3' ? s3Store : local)
export const localStorage = local // for the copy-to-S3 script
export const s3Storage = s3Store
