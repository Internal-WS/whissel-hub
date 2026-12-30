// pnpm library:import (src/lib/s3Import.ts) against a fake S3 server on this machine, through the real AWS SDK.
// Uses the local database from .env (throwaway clients, deleted at the end) and disk storage in a temp folder (never S3).
import 'dotenv/config'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { eq, inArray } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { clients, imageTags, libraryImages, libraryImageTags, users } from '../src/db/schema'
import { importFromSource, parseS3Url, s3Source } from '../src/lib/s3Import'

const tmp = mkdtempSync(path.join(os.tmpdir(), 'hub-s3-test-'))
process.env.STORAGE_DRIVER = 'disk'
process.env.UPLOADS_DIR = path.join(tmp, 'uploads')

const tag = Math.random().toString(36).slice(2, 8)
const png = (r: number, g: number, b: number) => sharp({ create: { width: 40, height: 30, channels: 3, background: { r, g, b } } }).png().toBuffer()
const objects = new Map<string, Buffer>()
const fakeSize = new Map<string, number>() // listed with this size (too big to bother serving)
const auth: string[] = []

// just enough of S3 for ListObjectsV2 (two keys a page, so paging is tested) and GetObject, path style
const server = http.createServer((req, res) => {
  auth.push(String(req.headers.authorization ?? ''))
  const u = new URL(req.url ?? '/', 'http://x')
  const [, bucket, ...rest] = u.pathname.split('/')
  if (bucket !== 'photos') { res.writeHead(404); return res.end() }
  if (u.searchParams.get('list-type') === '2') {
    const prefix = u.searchParams.get('prefix') ?? ''
    const keys = [...objects.keys(), ...fakeSize.keys()].filter((k) => k.startsWith(prefix)).sort()
    const start = Number(u.searchParams.get('continuation-token') ?? 0), page = keys.slice(start, start + 2), more = start + 2 < keys.length
    res.writeHead(200, { 'content-type': 'application/xml' })
    return res.end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>photos</Name><Prefix>${prefix}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>2</MaxKeys><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ''}${page.map((k) => `<Contents><Key>${k}</Key><Size>${fakeSize.get(k) ?? objects.get(k)!.length}</Size></Contents>`).join('')}</ListBucketResult>`)
  }
  const body = objects.get(decodeURIComponent(rest.join('/')))
  if (!body) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': body.length })
  res.end(body)
})

let env: Record<string, string | undefined>
let admin: typeof users.$inferSelect, one: typeof clients.$inferSelect, two: typeof clients.$inferSelect
before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()))
  env = {
    LIBRARY_IMPORT_S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LIBRARY_IMPORT_S3_FORCE_PATH_STYLE: 'true',
    LIBRARY_IMPORT_S3_REGION: 'us-east-1', LIBRARY_IMPORT_S3_ACCESS_KEY_ID: 'TESTKEYID', LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY: 'test-secret',
  }
  ;[admin] = await db.select().from(users).where(eq(users.agencyRole, 'super_admin')).limit(1)
  ;[one] = await db.insert(clients).values({ slug: `zz-s3-test-${tag}`, name: `ZZ S3 Test ${tag}` }).returning()
  ;[two] = await db.insert(clients).values({ slug: `zz-s3-two-${tag}`, name: `ZZ S3 Two ${tag}` }).returning()
  const red = await png(200, 20, 20), green = await png(20, 200, 20), blue = await png(20, 20, 200)
  objects.set('clients/one/Kitchen/Before/red.png', red)
  objects.set('clients/one/Photos/green.png', green)
  objects.set('clients/one/copy-of-red.png', red) // the same file under another name
  objects.set('clients/one/notes.txt', Buffer.from('not a photo'))
  objects.set('clients/one/fake.jpg', Buffer.from('this is text with a .jpg name, not an image'))
  objects.set('clients/one/IMG_1.HEIC', Buffer.from('heic'))
  fakeSize.set('clients/one/huge.jpg', 30 * 1024 * 1024)
  objects.set(`clients/${two.name}/blue.png`, blue)
  objects.set('clients/nobody-here/x.png', blue)
})
after(async () => {
  if (one && two) await db.delete(clients).where(inArray(clients.id, [one.id, two.id]))
  server.close()
  rmSync(tmp, { recursive: true, force: true })
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end()
})

const tagsOf = async (clientId: string) => {
  const rows = await db.select({ name: libraryImages.originalName, tag: imageTags.name }).from(libraryImages)
    .leftJoin(libraryImageTags, eq(libraryImageTags.imageId, libraryImages.id)).leftJoin(imageTags, eq(imageTags.id, libraryImageTags.tagId))
    .where(eq(libraryImages.clientId, clientId))
  const out: Record<string, string[]> = {}
  for (const r of rows) (out[r.name ?? ''] ??= []).push(...(r.tag ? [r.tag] : []))
  for (const k in out) out[k].sort()
  return out
}

describe('library:import from S3', () => {
  test('--from is read as bucket and folder', () => {
    assert.deepEqual(parseS3Url('s3://photos'), { bucket: 'photos', prefix: '' })
    assert.deepEqual(parseS3Url('s3://photos/clients/one'), { bucket: 'photos', prefix: 'clients/one/' })
    assert.throws(() => parseS3Url('https://photos.s3.amazonaws.com/x'), /s3:\/\//)
  })
  test('both keys or neither', async () => {
    await assert.rejects(s3Source('s3://photos/', { ...env, LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY: '' }), /both/)
  })
  test('the preview changes nothing', async () => {
    const r = await importFromSource(db, await s3Source('s3://photos/clients/one/', env), 'photos', { write: false, prefix: 'clients/one/', clientId: one.id, byUserId: admin.id })
    assert.equal(r.found, 6) // notes.txt isn't a photo
    assert.equal(r.wouldAdd, 4)
    assert.deepEqual(r.failed.map((f) => f.key).sort(), ['clients/one/IMG_1.HEIC', 'clients/one/huge.jpg'])
    assert.equal((await db.select().from(libraryImages).where(eq(libraryImages.clientId, one.id))).length, 0)
    assert.ok(auth.some((a) => a.includes('Credential=TESTKEYID/')), 'signed with the LIBRARY_IMPORT_S3_* key')
  })
  test('--write imports, tags by folder, skips copies and reports failures', async () => {
    const r = await importFromSource(db, await s3Source('s3://photos/clients/one', env), 'photos', { write: true, prefix: 'clients/one/', clientId: one.id, byUserId: admin.id, tags: ['From S3'] })
    assert.equal(r.added, 2)
    assert.equal(r.copies, 1)
    assert.deepEqual(r.failed.map((f) => f.key).sort(), ['clients/one/IMG_1.HEIC', 'clients/one/fake.jpg', 'clients/one/huge.jpg'])
    assert.match(r.failed.find((f) => f.key.endsWith('fake.jpg'))!.why, /JPEG|image|read/i)
    assert.deepEqual(await tagsOf(one.id), { 'red.png': ['Before', 'From S3', 'Kitchen'], 'green.png': ['From S3'] })
    const rows = await db.select().from(libraryImages).where(eq(libraryImages.clientId, one.id))
    assert.ok(rows.every((x) => x.sourceRef?.startsWith('s3:photos/clients/one/') && x.contentSha256 && x.fileId && x.uploadedBy === admin.id))
  })
  test('a second run adds nothing', async () => {
    const r = await importFromSource(db, await s3Source('s3://photos/clients/one/', env), 'photos', { write: true, prefix: 'clients/one/', clientId: one.id, byUserId: admin.id })
    assert.equal(r.added, 0)
    assert.equal(r.already, 2)
  })
  test('--clients-from-folders: each top folder names a client by slug or name', async () => {
    const r = await importFromSource(db, await s3Source('s3://photos/clients/', env), 'photos', {
      write: true, prefix: 'clients/', byUserId: admin.id,
      clientFor: async (f) => [one, two].find((c) => c.slug === f || c.name.toLowerCase() === f.toLowerCase() || f === 'one')?.id ?? null,
    })
    assert.equal(r.added, 1) // blue.png for the second client; the first client's photos were already imported
    assert.deepEqual(r.noClient, ['clients/nobody-here/x.png'])
    assert.deepEqual(Object.keys(await tagsOf(two.id)), ['blue.png'])
  })
})
