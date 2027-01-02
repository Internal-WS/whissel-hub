// Client logos uploaded in the Agency Hub (src/lib/logo.ts): checked by their bytes, shrunk to 256px WebP, stored under
// logos/<clientId>/ with a files row. Uses the local database from .env (a throwaway client, deleted at the end) and a
// temporary folder on disk for the files (never S3).
import 'dotenv/config'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { db } from '../src/db'
import { clients, files } from '../src/db/schema'
import { saveLogo, isLogoFile, isUploadedLogo } from '../src/lib/logo'
import { storage } from '../src/lib/storage'

const tmp = mkdtempSync(path.join(os.tmpdir(), 'hub-logo-test-'))
process.env.STORAGE_DRIVER = 'disk'
process.env.UPLOADS_DIR = path.join(tmp, 'uploads')

let c: typeof clients.$inferSelect
before(async () => { [c] = await db.insert(clients).values({ name: 'Logo test', slug: `logo-test-${Date.now()}` }).returning() })
after(async () => { await db.delete(files).where(eq(files.clientId, c.id)); await db.delete(clients).where(eq(clients.id, c.id)); rmSync(tmp, { recursive: true, force: true })
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end()
})

test('a big PNG is stored as a 256px WebP the hub serves', async () => {
  const big = await sharp({ create: { width: 1200, height: 600, channels: 4, background: { r: 255, g: 80, b: 0, alpha: 0.5 } } }).png().toBuffer()
  const url = await saveLogo(db, c.id, big, { originalName: 'logo.png' })
  assert.ok(isUploadedLogo(url))
  const file = url.split('/').pop()!
  assert.ok(isLogoFile(file))
  const stored = await storage().get(`logos/${c.id}/${file}`)
  assert.ok(stored)
  const m = await sharp(stored!).metadata()
  assert.equal(m.format, 'webp'); assert.equal(m.width, 256); assert.equal(m.height, 128); assert.ok(m.hasAlpha)
  const [row] = await db.select().from(files).where(eq(files.storageKey, `logos/${c.id}/${file}`))
  assert.equal(row.purpose, 'logo')
})

test('SVG, text and empty files are refused with a readable reason', async () => {
  await assert.rejects(saveLogo(db, c.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), /PNG, JPEG/)
  await assert.rejects(saveLogo(db, c.id, Buffer.from('hello there, not an image')), /PNG, JPEG/)
  await assert.rejects(saveLogo(db, c.id, Buffer.alloc(0)), /choose an image/)
})
