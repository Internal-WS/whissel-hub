// Copy uploaded files from the server's disk (UPLOADS_DIR) to the S3 bucket, keeping the same keys, so the hub can switch
// to STORAGE_DRIVER=s3 without changing anything in the database.
//   pnpm storage:to-s3            dry run: counts what is on disk, what is already in the bucket and what would be copied
//   pnpm storage:to-s3 --write    copies the missing files (safe to run again; files already in the bucket are skipped)
//   pnpm storage:to-s3 --write --overwrite   copies everything again
// Needs the S3_* settings (and AWS credentials) in .env; STORAGE_DRIVER can stay "local" until the copy is checked.
// Steps: run it with --write, set STORAGE_DRIVER=s3, restart the hub, check a few images and files, then run it once more
// with --write to pick up anything uploaded in between. Keep UPLOADS_DIR until you are sure.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { files } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { localStorage, s3Storage, uploadsDir } from '../src/lib/storage'
import { ATTACHMENT_TYPES, extOf } from '../src/lib/files'

const write = process.argv.includes('--write'), overwrite = process.argv.includes('--overwrite')
const PREFIXES = ['library', 'images', 'files']
const GUESS: Record<string, string> = { ...ATTACHMENT_TYPES, webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' }

async function main() {
  if (!process.env.S3_BUCKET) throw new Error('Set S3_BUCKET (and S3_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) in .env first.')
  console.log(`From ${uploadsDir()} to s3://${process.env.S3_BUCKET}/${process.env.S3_PREFIX ? `${process.env.S3_PREFIX.replace(/^\/+|\/+$/g, '')}/` : ''}${write ? '' : '   (dry run: add --write to copy)'}`)
  const types = new Map((await db.select({ key: files.storageKey, type: files.contentType }).from(files)).map((f) => [f.key, f.type]))
  const onDisk: string[] = []
  for (const p of PREFIXES) onDisk.push(...(await localStorage.list(p)))
  const inBucket = new Set<string>()
  for (const p of PREFIXES) for (const k of await s3Storage.list(p)) inBucket.add(k)

  const todo = onDisk.filter((k) => overwrite || !inBucket.has(k))
  const missing = [...types.keys()].filter((k) => !onDisk.includes(k) && !inBucket.has(k))
  console.log(`${onDisk.length} files on disk, ${inBucket.size} already in the bucket, ${todo.length} to copy.`)
  if (missing.length) console.log(`${missing.length} files the database knows about are in neither place (first few): ${missing.slice(0, 5).join(', ')}`)
  if (!write || !todo.length) return

  let done = 0, bytes = 0
  const failed: string[] = []
  for (const key of todo) {
    try {
      const body = await readFile(path.join(uploadsDir(), ...key.split('/')))
      await s3Storage.put(key, body, types.get(key) || GUESS[extOf(key)] || 'application/octet-stream')
      done++; bytes += body.length
      if (done % 50 === 0) console.log(`  ${done} of ${todo.length}…`)
    } catch (e) {
      failed.push(`${key}: ${(e as Error).message}`)
    }
  }
  console.log(`Copied ${done} files (${(bytes / 1024 / 1024).toFixed(1)} MB).${failed.length ? ` ${failed.length} failed:\n  ${failed.slice(0, 10).join('\n  ')}` : ''}`)
  if (failed.length) process.exitCode = 1
}

main().catch((e) => { console.error((e as Error).message); process.exitCode = 1 }).finally(() => pg.end())
