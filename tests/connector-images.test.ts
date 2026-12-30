// The connector's image tools (src/lib/connector.ts) and the safe downloader behind them (src/lib/remoteImage.ts).
// Run with `pnpm test`. Uses the local database from .env (a throwaway client, deleted at the end), saves files on disk in
// a temporary folder (never S3), and serves test images from a local https server with its own certificate.
import 'dotenv/config'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { eq, inArray } from 'drizzle-orm'
import sharp from 'sharp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { db } from '../src/db'
import { clients, libraryImages, users } from '../src/db/schema'
import { directUrl, downloadImage, imageProblem, isBlockedIp, LinkError } from '../src/lib/remoteImage'
import { hubServer } from '../src/lib/connector'

// files go to a temporary folder on disk, whatever .env says
const tmp = mkdtempSync(path.join(os.tmpdir(), 'hub-img-test-'))
process.env.STORAGE_DRIVER = 'disk'
process.env.UPLOADS_DIR = path.join(tmp, 'uploads')
process.env.SENTRY_DSN = ''
type Me = Parameters<typeof hubServer>[0]

// ── test images
const png = (r: number, g: number, b: number) => sharp({ create: { width: 64, height: 48, channels: 3, background: { r, g, b } } }).png().toBuffer()
let red: Buffer, green: Buffer, blue: Buffer
const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(40)])

// ── a local https server standing in for image hosts
const cert = path.join(tmp, 'cert.pem'), key = path.join(tmp, 'key.pem')
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=img.test',
  '-addext', 'subjectAltName=DNS:img.test,DNS:internal.test'], { stdio: 'ignore' })
let port = 0
const server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const send = (type: string, body: Buffer | string, extra: Record<string, string> = {}) => { res.writeHead(200, { 'content-type': type, ...extra }); res.end(body) }
  const go = (to: string) => { res.writeHead(302, { location: to }); res.end() }
  switch (req.url) {
    case '/red.png': return send('image/png', red)
    case '/green.png': return send('image/png', green)
    case '/blue.png': return send('application/octet-stream', blue)
    case '/named': return send('image/png', blue, { 'content-disposition': "attachment; filename=\"fallback.png\"; filename*=UTF-8''Kitchen%2FReno%07.png" })
    case '/fake.jpg': return send('image/jpeg', Buffer.from('definitely not an image, just some text pretending'))
    case '/html': return send('text/html; charset=utf-8', '<!DOCTYPE html><html><body>Sign in to continue</body></html>')
    case '/scan': return send('application/octet-stream', '<html><head><title>Google Drive - Virus scan warning</title></head></html>')
    case '/svg': return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')
    case '/heic': return send('image/heic', heic)
    case '/forbidden': res.writeHead(403); return res.end('no')
    case '/redirect': return go('/green.png')
    case '/to-internal': return go(`https://internal.test:${port}/red.png`)
    case '/to-http': return go(`http://img.test:${port}/red.png`)
    case '/to-metadata': return go('https://169.254.169.254/latest/meta-data/')
    case '/loop': return go('/loop')
    case '/declared-big': res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': String(500 * 1024 * 1024) }); return res.end()
    case '/big': { // no length given: the limit has to hold while it streams
      res.writeHead(200, { 'content-type': 'image/jpeg' })
      res.write(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
      let sent = 0
      const t = setInterval(() => { if (sent > 2_000_000 || res.destroyed) { clearInterval(t); res.end(); return } res.write(Buffer.alloc(64 * 1024, 7)); sent += 64 * 1024 }, 1)
      return
    }
    case '/hang': return // never answers
    default: res.writeHead(404); res.end()
  }
})
const at = (p: string) => `https://img.test:${port}${p}`

// the test hosts resolve to this machine (allowed here only); internal.test resolves to a private address
const dl = {
  ca: readFileSync(cert),
  resolve: async (host: string) => [{ address: host === 'internal.test' ? '10.0.0.5' : '127.0.0.1', family: 4 }],
  isBlocked: (ip: string) => ip !== '127.0.0.1' && isBlockedIp(ip),
  maxBytes: 1_000_000, timeoutMs: 1500,
}

// ── people and clients
let admin: typeof users.$inferSelect
const person = (agencyRole: 'team' | null, pageAccess: Record<string, string>): Me => ({ ...admin, agencyRole, pageAccess, memberships: [] } as Me)
let editor: Me, marketer: Me, viewer: Me, viewOnlyConnector: Me, noLibrary: Me, clientLogin: Me
let clientA: typeof clients.$inferSelect, clientB: typeof clients.$inferSelect, photoB: typeof libraryImages.$inferSelect
const tag = Math.random().toString(36).slice(2, 8)

before(async () => {
  red = await png(220, 30, 30); green = await png(30, 200, 60); blue = await png(30, 60, 220)
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()))
  port = (server.address() as AddressInfo).port
  ;[admin] = await db.select().from(users).where(eq(users.agencyRole, 'super_admin')).limit(1)
  assert.ok(admin, 'the local database needs a super admin (pnpm db:seed)')
  editor = person('team', { connector: 'edit', images: 'edit' })
  marketer = person('team', { connector: 'edit', marketing: 'edit' })
  viewer = person('team', { connector: 'edit', images: 'view' })
  viewOnlyConnector = person('team', { connector: 'view', images: 'edit' })
  noLibrary = person('team', { connector: 'edit', content: 'edit' })
  clientLogin = person(null, {})
  ;[clientA] = await db.insert(clients).values({ slug: `zz-img-test-${tag}`, name: `ZZ Image Test ${tag}` }).returning()
  ;[clientB] = await db.insert(clients).values({ slug: `zz-img-test-b-${tag}`, name: `ZZ Image Test B ${tag}` }).returning()
  ;[photoB] = await db.insert(libraryImages).values({ clientId: clientB.id, fileName: 'x.webp', previewName: 'x-preview.jpg', originalName: 'b.jpg' }).returning()
})

async function connect(me: Me) {
  const s = hubServer(me, 'Claude', { download: dl })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await s.connect(a)
  const c = new Client({ name: 'test', version: '1.0.0' })
  await c.connect(b)
  return async (name: string, args: Record<string, unknown>) => {
    const r = await c.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean }
    const text = r.content[0].text
    return r.isError ? { error: text } : JSON.parse(text)
  }
}

after(async () => {
  if (clientA && clientB) await db.delete(clients).where(inArray(clients.id, [clientA.id, clientB.id]))
  server.close()
  rmSync(tmp, { recursive: true, force: true })
  await (globalThis as unknown as { pg?: { end: () => Promise<void> } }).pg?.end()
})

describe('share links', () => {
  test('Google Drive file links become direct downloads', () => {
    for (const u of ['https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing', 'https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp', 'https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=view']) {
      assert.deepEqual(directUrl(u), { url: 'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download' })
    }
  })
  test('Dropbox file links get dl=1 and keep rlkey', () => {
    const r = directUrl('https://www.dropbox.com/scl/fi/abc123/Kitchen.jpg?rlkey=xyz789&st=q1&dl=0')
    assert.ok('url' in r)
    const u = new URL(r.url)
    assert.equal(u.searchParams.get('dl'), '1')
    assert.equal(u.searchParams.get('rlkey'), 'xyz789')
    assert.equal(u.pathname, '/scl/fi/abc123/Kitchen.jpg')
    const old = directUrl('https://dropbox.com/s/abc123/photo.png?dl=0')
    assert.ok('url' in old && new URL(old.url).searchParams.get('dl') === '1')
  })
  test('folder links ask for file links', () => {
    for (const u of ['https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp', 'https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOp?usp=sharing',
      'https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=1&dl=0', 'https://www.dropbox.com/sh/abc123/xyz?dl=0']) {
      const r = directUrl(u)
      assert.ok('error' in r && /folder link/.test(r.error) && /each file/.test(r.error), u)
    }
  })
  test('Google Docs, plain http and odd links are refused', () => {
    assert.ok('error' in directUrl('https://docs.google.com/document/d/1abc/edit'))
    assert.ok('error' in directUrl('http://example.com/a.jpg'))
    assert.ok('error' in directUrl('ftp://example.com/a.jpg'))
    assert.ok('error' in directUrl('https://user:pass@example.com/a.jpg'))
    assert.ok('error' in directUrl('not a link'))
    assert.deepEqual(directUrl('https://example.com/a.jpg'), { url: 'https://example.com/a.jpg' })
  })
})

describe('blocked addresses', () => {
  test('private, local, link-local and metadata addresses are blocked', () => {
    for (const ip of ['127.0.0.1', '127.8.9.10', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
      '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::5', '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:7f00:1', '64:ff9b::a9fe:a9fe',
      '2002:a00:1::1', '::127.0.0.1', 'ff02::1', 'not-an-ip']) assert.equal(isBlockedIp(ip), true, ip)
  })
  test('public addresses are allowed', () => {
    for (const ip of ['8.8.8.8', '142.250.72.14', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001::200e', '::ffff:8.8.8.8']) assert.equal(isBlockedIp(ip), false, ip)
  })
  test('the downloader refuses them before connecting, with real DNS', async () => {
    for (const u of ['https://127.0.0.1/a.jpg', 'https://localhost/a.jpg', 'https://[::1]/a.jpg', 'https://169.254.169.254/latest/meta-data/', 'https://10.0.0.1/a.png', 'https://[::ffff:127.0.0.1]/a.png']) {
      await assert.rejects(downloadImage(u, { timeoutMs: 3000 }), (e: Error) => e instanceof LinkError && /private or internal/.test(e.message), u)
    }
    await assert.rejects(downloadImage('http://example.com/a.jpg'), /Only https/)
  })
  test('a host name that resolves to a private address is refused', async () => {
    await assert.rejects(downloadImage(at('/red.png').replace('img.test', 'internal.test'), dl), /private or internal/)
  })
  test('redirects are checked again each time', async () => {
    const ok = await downloadImage(at('/redirect'), dl)
    assert.ok(ok.bytes.equals(green))
    await assert.rejects(downloadImage(at('/to-internal'), dl), /private or internal/)
    await assert.rejects(downloadImage(at('/to-metadata'), dl), /private or internal/)
    await assert.rejects(downloadImage(at('/to-http'), dl), /isn’t https/)
    await assert.rejects(downloadImage(at('/loop'), dl), /redirected too many times/)
  })
})

describe('downloads', () => {
  test('size limits hold while streaming and on a declared size', async () => {
    await assert.rejects(downloadImage(at('/big'), dl), /over/)
    await assert.rejects(downloadImage(at('/declared-big'), dl), /over/)
  })
  test('a server that never answers times out', async () => {
    const t = Date.now()
    await assert.rejects(downloadImage(at('/hang'), { ...dl, timeoutMs: 500 }), /too long/)
    assert.ok(Date.now() - t < 3000)
  })
  test('the real type comes from the bytes', async () => {
    const blueFile = await downloadImage(at('/blue.png'), dl) // sent as application/octet-stream
    assert.equal(imageProblem(blueFile.bytes, blueFile.contentType), null)
    const fake = await downloadImage(at('/fake.jpg'), dl) // sent as image/jpeg
    assert.match(imageProblem(fake.bytes, fake.contentType)!, /isn’t a JPEG/)
    const html = await downloadImage(at('/html'), dl)
    assert.match(imageProblem(html.bytes, html.contentType)!, /isn’t publicly accessible/)
    const scan = await downloadImage(at('/scan'), dl)
    assert.match(imageProblem(scan.bytes, scan.contentType)!, /isn’t publicly accessible/)
    const svg = await downloadImage(at('/svg'), dl)
    assert.match(imageProblem(svg.bytes, svg.contentType)!, /SVG/)
    const h = await downloadImage(at('/heic'), dl)
    assert.match(imageProblem(h.bytes, h.contentType)!, /HEIC/)
    await assert.rejects(downloadImage(at('/forbidden'), dl), /isn’t publicly accessible/)
  })
})

describe('permissions', () => {
  test('read-only library access can list but not change anything', async () => {
    const call = await connect(viewer)
    const list = await call('list_client_images', { client: clientB.slug })
    assert.equal(list.total, 1)
    for (const [name, args] of [
      ['add_client_images', { client: clientB.slug, items: [{ url: at('/red.png') }] }],
      ['update_client_image', { id: photoB.id, alt_text: 'x' }],
      ['tag_client_images', { ids: [photoB.id], add: ['x'] }],
      ['delete_client_image', { id: photoB.id }],
    ] as const) assert.match((await call(name, args)).error ?? '', /needs Image library: Edit/, name)
    const [still] = await db.select().from(libraryImages).where(eq(libraryImages.id, photoB.id))
    assert.equal(still.archivedAt, null)
    assert.equal(still.altText, null)
  })
  test('no library access, a view-only connector and client logins are refused', async () => {
    assert.match((await (await connect(noLibrary))('list_client_images', { client: clientB.slug })).error, /needs Image library: View/)
    assert.match((await (await connect(viewOnlyConnector))('add_client_images', { client: clientB.slug, items: [{ url: at('/red.png') }] })).error, /connector access is View/)
    assert.match((await (await connect(clientLogin))('list_client_images', { client: clientB.slug })).error, /can’t use the connector/)
  })
  test('Marketing Hub: Edit counts, as on the Images tab', async () => {
    const r = await (await connect(marketer))('update_client_image', { id: photoB.id, alt_text: 'Set by marketing' })
    assert.equal(r.image.alt_text, 'Set by marketing')
  })
  test('ids must be real images of an active client', async () => {
    const call = await connect(editor)
    assert.match((await call('update_client_image', { id: '00000000-0000-4000-8000-000000000000', alt_text: 'x' })).error, /No image has that id/)
    assert.match((await call('delete_client_image', { id: 'nope' })).error, /isn’t an image id/)
    await db.update(clients).set({ active: false }).where(eq(clients.id, clientB.id))
    try {
      assert.match((await call('update_client_image', { id: photoB.id, alt_text: 'x' })).error, /No image has that id/)
      assert.match((await call('delete_client_image', { id: photoB.id })).error, /No image has that id/)
      assert.match((await call('list_client_images', { client: clientB.slug })).error, /No active client/)
    } finally { await db.update(clients).set({ active: true }).where(eq(clients.id, clientB.id)) }
  })
})

describe('the image tools', () => {
  const ids: Record<string, string> = {}
  test('add_client_images: one result per link, failures don’t stop the rest', async () => {
    const call = await connect(editor)
    const r = await call('add_client_images', { client: clientA.slug, items: [
      { url: at('/red.png'), file_name: 'Red/../wall.png', alt_text: 'A red wall', tags: ['Kitchen', 'kitchen', ' Exterior '] },
      { url: at('/red.png') }, // the same file again
      { url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp' },
      { url: at('/html') },
      { url: at('/big') },
      { url: at('/to-internal') },
      { url: at('/svg') },
      { url: at('/fake.jpg') },
      { url: at('/named'), description: 'Blue sky' },
    ] })
    assert.deepEqual(r.results.map((x: { result: string }) => x.result), ['added', 'skipped', 'failed', 'failed', 'failed', 'failed', 'failed', 'failed', 'added'])
    assert.equal(r.added, 2); assert.equal(r.skipped, 1); assert.equal(r.failed, 6)
    assert.match(r.results[1].reason, /already in the client’s library/)
    assert.equal(r.results[1].id, r.results[0].id)
    assert.match(r.results[2].reason, /folder link/)
    assert.match(r.results[3].reason, /isn’t publicly accessible/)
    assert.match(r.results[4].reason, /over/)
    assert.match(r.results[5].reason, /private or internal/)
    assert.match(r.results[6].reason, /SVG/)
    assert.equal(r.results[0].file_name, 'Red_.._wall.png')
    assert.equal(r.results[8].file_name, 'Kitchen_Reno.png')
    ids.red = r.results[0].id; ids.blue = r.results[8].id
    const rows = await db.select().from(libraryImages).where(eq(libraryImages.clientId, clientA.id))
    assert.equal(rows.length, 2)
    assert.ok(rows.every((x) => /^[0-9a-f]{64}$/.test(x.contentSha256 ?? '') && x.fileId && x.uploadedBy === admin.id && !x.fromClient))
  })
  test('list_client_images: search, tags and paging', async () => {
    const call = await connect(viewer)
    const all = await call('list_client_images', { client: clientA.slug })
    assert.equal(all.total, 2)
    const red = all.images.find((i: { id: string }) => i.id === ids.red)
    assert.deepEqual(red.tags.sort(), ['Exterior', 'Kitchen'])
    assert.equal(red.alt_text, 'A red wall')
    assert.match(red.url, new RegExp(`/media/library/${clientA.id}/[0-9a-f-]{36}\\.webp$`))
    assert.equal(red.added_by, admin.name?.trim() || admin.email.split('@')[0])
    assert.deepEqual(all.tags.map((t: { name: string; photos: number }) => [t.name, t.photos]).sort(), [['Exterior', 1], ['Kitchen', 1]])
    assert.equal((await call('list_client_images', { client: clientA.slug, search: 'exterior' })).total, 1)
    assert.equal((await call('list_client_images', { client: clientA.slug, search: 'kitchen' })).total, 2) // a tag on one, the file name of the other
    assert.equal((await call('list_client_images', { client: clientA.slug, search: 'blue sky' })).images[0].id, ids.blue)
    assert.equal((await call('list_client_images', { client: clientA.slug, tag: 'EXTERIOR' })).total, 1)
    const page = await call('list_client_images', { client: clientA.slug, limit: 1, offset: 1 })
    assert.equal(page.images.length, 1); assert.equal(page.more, false)
  })
  test('update_client_image and tag_client_images', async () => {
    const call = await connect(editor)
    let r = await call('update_client_image', { id: ids.red, file_name: 'red-wall.png', alt_text: '', tags: ['Bathroom'] })
    assert.equal(r.image.file_name, 'red-wall.png'); assert.equal(r.image.alt_text, null); assert.deepEqual(r.image.tags, ['Bathroom'])
    r = await call('update_client_image', { id: ids.red, add_tags: ['Before'], remove_tags: ['bathroom'] })
    assert.deepEqual(r.image.tags, ['Before'])
    assert.match((await call('update_client_image', { id: ids.red })).error, /Say what to change/)
    const t = await call('tag_client_images', { ids: [ids.red, ids.blue], add: ['Portfolio'], remove: ['Before'] })
    assert.equal(t.images, 2)
    const list = await call('list_client_images', { client: clientA.slug, tag: 'portfolio' })
    assert.equal(list.total, 2)
    assert.match((await call('tag_client_images', { ids: [ids.red, photoB.id], add: ['x'] })).error, /more than one client/)
  })
  test('delete_client_image is marked destructive and archives the photo', async () => {
    const call = await connect(editor)
    const s = hubServer(editor, 'Claude')
    const [a, b] = InMemoryTransport.createLinkedPair(); await s.connect(a)
    const c = new Client({ name: 'test', version: '1.0.0' }); await c.connect(b)
    const tools = (await c.listTools()).tools
    const del = tools.find((x) => x.name === 'delete_client_image')!
    assert.equal(del.annotations?.destructiveHint, true)
    assert.match(del.description ?? '', /confirm/)
    assert.equal(tools.find((x) => x.name === 'list_client_images')!.annotations?.readOnlyHint, true)
    for (const name of ['list_clients', 'list_deliverables', 'list_queue', 'get_deliverable', 'save_draft', 'add_note']) assert.ok(tools.some((x) => x.name === name), name)
    const r = await call('delete_client_image', { id: ids.red })
    assert.equal(r.deleted, true)
    const [row] = await db.select().from(libraryImages).where(eq(libraryImages.id, ids.red))
    assert.ok(row.archivedAt)
    assert.equal((await call('list_client_images', { client: clientA.slug })).total, 1)
    assert.match((await call('update_client_image', { id: ids.red, alt_text: 'x' })).error, /No image has that id/)
    // a deleted photo's file can be added again; the one still there is skipped
    const again = await call('add_client_images', { client: clientA.slug, items: [{ url: at('/red.png') }, { url: at('/named') }] })
    assert.deepEqual(again.results.map((x: { result: string }) => x.result), ['added', 'skipped'])
  })
})
