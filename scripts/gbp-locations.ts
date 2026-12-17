// Lists every Google Business Profile the hub's Google account can reach, straight from Google, and which hub client
// each one belongs to (matched by website). Shows which clients still need to add the hub's account as a Manager.
//   pnpm gbp:locations          list only
//   pnpm gbp:locations --link   also links matched profiles to clients that have none linked yet
// Fix links by hand on each client's Connections page (Agency Hub → client → Connections).
import { eq } from 'drizzle-orm'
import { clients } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { hasOAuth } from '../src/jobs/google'
import { listGbpLocations } from '../src/jobs/gbp'

const host = (u: string | null | undefined) => (u || '').toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]

async function main() {
  if (!hasOAuth()) throw new Error('The Google sign-in isn\'t set up: see docs/connect-apis.md.')
  const link = process.argv.includes('--link')
  const [found, list] = await Promise.all([listGbpLocations(), db.select().from(clients).where(eq(clients.active, true)).orderBy(clients.name)])
  console.log(`The hub's Google account can reach ${found.length} Business Profile location(s).\n`)
  const byClient = new Map<string, typeof found>()
  const other: typeof found = []
  for (const l of found) {
    const c = list.find((x) => host(x.website) && host(x.website) === host(l.website))
    if (c) byClient.set(c.id, [...(byClient.get(c.id) ?? []), l])
    else other.push(l)
  }
  const missing: string[] = []
  for (const c of list) {
    const locs = byClient.get(c.id) ?? []
    if (!locs.length) { missing.push(c.name); continue }
    const linked = c.gbpLocations.length ? 'linked' : link ? 'linking now' : 'not linked yet'
    console.log(`${c.name} (${linked})`)
    for (const l of locs) console.log(`  ${l.title}${l.address ? `, ${l.address}` : ''}\n    ${l.name}`)
    if (link && !c.gbpLocations.length) await db.update(clients).set({ gbpLocations: locs.map((l) => l.name) }).where(eq(clients.id, c.id))
  }
  if (other.length) {
    console.log('\nNot matched to a client (no client with the same website; link them by hand if they belong to one):')
    for (const l of other) console.log(`  ${l.title}${l.website ? ` (${host(l.website)})` : ''}\n    ${l.name}`)
  }
  if (missing.length) console.log(`\nNo profile found for ${missing.length} client(s): ${missing.join(', ')}.\nAdd the hub's Google account as a Manager on their profile (or check they have one).`)
  if (!link && [...byClient.keys()].some((id) => !list.find((c) => c.id === id)?.gbpLocations.length)) console.log('\nRun again with --link to link the matched profiles.')
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }).finally(() => pg.end())
