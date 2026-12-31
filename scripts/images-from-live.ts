// Photos for live deliverables with none in the hub, from their own live pages (src/lib/liveImages.ts). The same as the
// Agency Hub's "Photos from live pages" button, from the command line.
//   pnpm images:from-live [--client=<slug>] [--kinds=blog|all|blog,service] [--limit=N] [--most=4] [--write]
// Preview (default) reads the pages and says what it would add; --write saves the photos in each client's library
// (tagged Website) and attaches them, the first as featured. Only deliverables with an https live URL and no photo at
// all; a photo found on 3 or more of a client's pages (a site banner, a default social image) is left out (--common=N).
// Safe to run again: done ones have photos and are skipped, and photos are reused by address. One page at a time, with a
// short pause, so the clients' sites aren't hammered. Run where the hub's real database and storage are (the server).
import { and, asc, eq, isNull } from 'drizzle-orm'
import { users } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { fillFromLive } from '../src/lib/liveImages'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)

async function main() {
  const write = flag('write'), kinds = (arg('kinds') ?? 'blog').split(',').map((k) => k.trim()).filter(Boolean)
  const [by] = await db.select({ id: users.id }).from(users).where(and(eq(users.agencyRole, 'super_admin'), isNull(users.deactivatedAt))).orderBy(asc(users.createdAt)).limit(1)
  let said = -1
  const r = await fillFromLive(db, {
    slug: arg('client'), kinds, write, by: by?.id ?? null,
    limit: Number(arg('limit') ?? 0) || 0, most: Number(arg('most') ?? 4) || 4, common: Number(arg('common') ?? 3) || 3,
  }, (p) => {
    if (p.phase === 'reading' && p.read === 0 && said < 0) { said = 0; console.log(`${p.total} live ${kinds.join('/')} deliverables with no photo. Reading their pages…`) }
    if (p.phase === 'reading' && p.read && p.read % 50 === 0 && p.read !== said) { said = p.read; console.log(`  ${p.read} of ${p.total} read`) }
  })
  for (const c of r.clients) {
    console.log(`\n${c.name}: ${c.pages} pages, ${c.withPhotos} with photos (${c.photos} photos), ${c.unread} couldn’t be read, ${c.pages - c.withPhotos - c.unread} with none found${c.siteWide ? `; ${c.siteWide} photos left out as site-wide` : ''}${write ? `; ${c.attached} attached` : ''}`)
    for (const e of c.examples) console.log(`   e.g. ${e}`)
    for (const w of c.why) console.log(`   couldn’t read: ${w}`)
  }
  const would = r.clients.reduce((n, c) => n + c.withPhotos, 0), photos = r.clients.reduce((n, c) => n + c.photos, 0)
  console.log(`\n${write ? 'Done' : 'Preview'}: ${write ? r.saved : would} of ${r.total} deliverables ${write ? 'got' : 'would get'} photos (${write ? `${r.attached} attached, ${r.photoErrors} photos couldn’t be saved` : `${photos} photos`}); ${r.unread} pages couldn’t be read.${write ? '' : ' Add --write to save them.'}`)
}

main().then(() => pg.end(), async (e) => { console.error(e instanceof Error ? e.message : e); await pg.end(); process.exit(1) })
