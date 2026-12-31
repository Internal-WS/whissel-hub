// Photos for live deliverables with none in the hub, from their own live pages (src/lib/liveImages.ts).
//   pnpm images:from-live [--client=<slug>] [--kinds=blog|all|blog,service] [--limit=N] [--most=4] [--write]
// Preview (default) reads the pages and says what it would add; --write saves the photos in each client's library
// (tagged Website) and attaches them, the first as featured. Only deliverables with an https live URL and no photo at
// all; a photo found on 3 or more of a client's pages (a site banner, a default social image) is left out (--common=N).
// Safe to run again: done ones have photos and are skipped, and photos are reused by address. One page at a time, with a
// short pause, so the clients' sites aren't hammered. Run where the hub's real database and storage are (the server).
import { and, asc, eq, inArray, isNull, notExists, sql } from 'drizzle-orm'
import { clients, contentImages, contentItems, users } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { attachInOrder, scanArticle, siteImageId, websiteTag } from '../src/lib/liveImages'
import type { SiteImage } from '../src/lib/siteImages'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const write = flag('write'), slug = arg('client'), kinds = (arg('kinds') ?? 'blog').split(',').map((k) => k.trim()).filter(Boolean)
  const limit = Number(arg('limit') ?? 0) || 0, most = Math.min(10, Math.max(1, Number(arg('most') ?? 4) || 4)), common = Math.max(2, Number(arg('common') ?? 3) || 3)
  const [by] = await db.select({ id: users.id }).from(users).where(and(eq(users.agencyRole, 'super_admin'), isNull(users.deactivatedAt))).orderBy(asc(users.createdAt)).limit(1)
  const items = await db.select({ id: contentItems.id, clientId: contentItems.clientId, client: clients.name, url: contentItems.liveUrl })
    .from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), slug ? eq(clients.slug, slug) : undefined, kinds.includes('all') ? sql`${contentItems.kind} <> 'gbp'` : inArray(contentItems.kind, kinds),
      sql`${contentItems.liveUrl} ~* '^https?://'`,
      notExists(db.select({ x: sql`1` }).from(contentImages).where(eq(contentImages.itemId, contentItems.id)))))
    .orderBy(clients.name, contentItems.period)
    .limit(limit || 100_000)
  console.log(`${items.length} live ${kinds.join('/')} deliverables with no photo${slug ? ` for ${slug}` : ''}. Reading their pages…`)

  // 1. read every page
  const found = new Map<string, SiteImage[]>(), failed = new Map<string, string>()
  for (const [n, it] of items.entries()) {
    try { found.set(it.id, await scanArticle(it.url!.replace(/^http:/i, 'https:'), most + 3)) } catch (e) { failed.set(it.id, e instanceof Error ? e.message : String(e)) }
    if ((n + 1) % 50 === 0) console.log(`  ${n + 1} of ${items.length} read`)
    await pause(250)
  }
  // 2. leave out photos that are on many of a client's pages
  const seenOn = new Map<string, number>()
  for (const it of items) for (const img of found.get(it.id) ?? []) seenOn.set(`${it.clientId} ${img.url}`, (seenOn.get(`${it.clientId} ${img.url}`) ?? 0) + 1)
  const picks = new Map(items.map((it) => [it.id, (found.get(it.id) ?? []).filter((img) => (seenOn.get(`${it.clientId} ${img.url}`) ?? 0) < common).slice(0, most)]))

  // 3. per client: what it found (and saves, with --write)
  const byClient = [...new Map(items.map((i) => [i.clientId, i.client])).entries()]
  let totalItems = 0, totalPhotos = 0, totalSaved = 0, totalErr = 0
  for (const [clientId, name] of byClient) {
    const mine = items.filter((i) => i.clientId === clientId)
    const withPhotos = mine.filter((i) => picks.get(i.id)!.length)
    const photos = withPhotos.reduce((n, i) => n + picks.get(i.id)!.length, 0)
    const left = [...seenOn.entries()].filter(([k, v]) => k.startsWith(`${clientId} `) && v >= common).length
    console.log(`\n${name}: ${mine.length} pages, ${withPhotos.length} with photos (${photos} photos), ${mine.filter((i) => failed.has(i.id)).length} couldn’t be read, ${mine.length - withPhotos.length - mine.filter((i) => failed.has(i.id)).length} with none found${left ? `; ${left} photos left out as site-wide` : ''}`)
    for (const it of withPhotos.slice(0, 2)) console.log(`   e.g. ${it.url} → ${picks.get(it.id)!.map((p) => p.url.split('/').pop()).join(', ')}`)
    const why = [...new Set(mine.map((i) => failed.get(i.id)).filter(Boolean))].slice(0, 2)
    for (const w of why) console.log(`   couldn’t read: ${w}`)
    totalItems += withPhotos.length; totalPhotos += photos
    if (!write || !withPhotos.length) continue
    const tag = await websiteTag(db, clientId)
    for (const it of withPhotos) {
      const ids: { id: string; alt: string | null; name: string | null }[] = []
      for (const img of picks.get(it.id)!) {
        try { ids.push({ id: await siteImageId(db, clientId, img, by?.id ?? null, tag), alt: img.alt, name: img.url.split('/').pop() ?? null }) } catch { totalErr++ }
        await pause(150)
      }
      if (ids.length) totalSaved += await attachInOrder(db, it.id, ids, by?.id ?? null)
    }
  }
  console.log(`\n${write ? 'Done' : 'Preview'}: ${totalItems} of ${items.length} deliverables ${write ? 'got' : 'would get'} photos (${write ? `${totalSaved} attached, ${totalErr} photos couldn’t be saved` : `${totalPhotos} photos`}); ${failed.size} pages couldn’t be read.${write ? '' : ' Add --write to save them.'}`)
}

main().then(() => pg.end(), async (e) => { console.error(e instanceof Error ? e.message : e); await pg.end(); process.exit(1) })
