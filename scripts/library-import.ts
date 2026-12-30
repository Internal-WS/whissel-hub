// Bulk import of photos from an S3 bucket into clients' image libraries (src/lib/s3Import.ts).
//   pnpm library:import --client=<slug> --from=s3://bucket/folder/            preview: what it finds and would add
//   pnpm library:import --client=<slug> --from=s3://bucket/folder/ --write    imports (safe to run again)
//   pnpm library:import --clients-from-folders --from=s3://bucket/clients/ --write
//       one folder per client under --from, named with the client's slug or name (case ignored)
// Options: --by=<username> (who the photos are "added by"; default: the first super admin), --tags=a,b (on every photo),
// --no-folder-tags (by default the folders a photo sits in become its tags), --limit=N (try the first N only).
// The source bucket's keys: LIBRARY_IMPORT_S3_ACCESS_KEY_ID, LIBRARY_IMPORT_S3_SECRET_ACCESS_KEY, LIBRARY_IMPORT_S3_REGION,
// and for R2/Backblaze/Wasabi LIBRARY_IMPORT_S3_ENDPOINT (+ LIBRARY_IMPORT_S3_FORCE_PATH_STYLE=true if needed), in .env.
// Read-only access to the bucket is enough. Photos are saved in the hub's own storage (STORAGE_DRIVER), so run it where
// the hub's real database and storage are (on the server), not against a laptop's test data.
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { clients, users } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { importFromSource, parseS3Url, s3Source } from '../src/lib/s3Import'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)

async function main() {
  const from = arg('from'), slug = arg('client'), perFolder = flag('clients-from-folders'), write = flag('write')
  if (!from || (!slug && !perFolder) || (slug && perFolder)) {
    throw new Error('Use --from=s3://bucket/folder/ with either --client=<slug> or --clients-from-folders. Add --write to import.')
  }
  const { bucket, prefix } = parseS3Url(from)

  const active = await db.select({ id: clients.id, slug: clients.slug, name: clients.name }).from(clients).where(eq(clients.active, true))
  const one = slug ? active.find((c) => c.slug.toLowerCase() === slug.toLowerCase()) : undefined
  if (slug && !one) throw new Error(`No active client has the slug “${slug}”.`)

  const byName = arg('by')
  const [by] = byName
    ? await db.select({ id: users.id, username: users.username }).from(users).where(sql`lower(${users.username}) = lower(${byName})`)
    : await db.select({ id: users.id, username: users.username }).from(users).where(and(eq(users.agencyRole, 'super_admin'), isNull(users.deactivatedAt))).orderBy(asc(users.createdAt)).limit(1)
  if (!by) throw new Error(byName ? `No login called “${byName}”.` : 'No active super admin to put as the one who added them; use --by=<username>.')

  const source = await s3Source(from)
  console.log(`From ${source.label} into ${one ? `${one.name} (${one.slug})` : 'the client named by each top folder'}, added by ${by.username}${write ? '' : '   (preview: add --write to import)'}`)
  const limit = Number(arg('limit')) || undefined
  const r = await importFromSource(db, source, bucket, {
    write, prefix, byUserId: by.id, limit, folderTags: !flag('no-folder-tags'),
    tags: (arg('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    clientId: one?.id,
    clientFor: perFolder ? async (folder) => {
      const f = folder.trim().toLowerCase()
      return active.find((c) => c.slug.toLowerCase() === f || c.name.toLowerCase() === f)?.id ?? null
    } : undefined,
    log: (l) => console.log(l),
  })

  console.log(`\n${r.found} photos found.`)
  if (write) console.log(`${r.added} added, ${r.already} already imported, ${r.copies} exact copies of photos already in the library, ${r.failed.length} failed.`)
  else console.log(`${r.wouldAdd} would be imported, ${r.already} already imported, ${r.failed.length} can’t be (below). Exact copies are only spotted while importing.`)
  if (r.noClient.length) {
    const folders = [...new Set(r.noClient.map((k) => (k.startsWith(prefix) ? k.slice(prefix.length) : k).split('/')[0]))]
    console.log(`${r.noClient.length} photos are in folders that don’t match an active client (by slug or name): ${folders.slice(0, 20).join(', ')}`)
  }
  for (const f of r.failed.slice(0, 50)) console.log(`  ✗ ${f.key}: ${f.why}`)
  if (r.failed.length > 50) console.log(`  …and ${r.failed.length - 50} more`)
}

main().then(() => pg.end(), async (e) => { console.error(e instanceof Error ? e.message : e); await pg.end(); process.exit(1) })
