// Moves the hub's data from one PostgreSQL database to another (for example from the current server's database to the
// production one), keeping every record's id so all the links between records still hold. See docs/data-migration.md.
//
//   pnpm data:export [--out=<folder>] [--skip=<table>,...]
//       Writes every table to migration-data/<date-time>/ (or --out): <table>.json for the import, <table>.csv to look
//       over in a spreadsheet, and manifest.json (row counts, columns, which tables link to which, checksums, database
//       version). It reads one consistent snapshot, so the hub can stay open while it runs.
//   pnpm data:import --from=<folder>            preview: checks the files and the target database, changes nothing
//   pnpm data:import --from=<folder> --write    loads everything in one transaction: all of it, or nothing
//
// Both use DATABASE_URL from .env; put DATABASE_URL=... in front of the command to point at another database.
// The target must be empty and migrated to the same version as the source (pnpm db:migrate).
// The files hold client data, password hashes and the keys websites use to send leads. They stay out of git
// (/migration-data/ is ignored): never email or commit them, and delete them once the import has been checked.
import 'dotenv/config'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, writeSync } from 'node:fs'
import path from 'node:path'
import postgres from 'postgres'

const FORMAT = 'whissel-hub-data/1'
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const write = process.argv.includes('--write')

class Stop extends Error {}
const stop = (msg: string): never => { throw new Stop(msg) }

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (.env).')
  process.exit(1)
}
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} })
const q = (name: string) => `"${name.replace(/"/g, '""')}"`

type Column = { name: string; type: string }
type Table = { name: string; columns: Column[]; key: string[]; parents: string[]; counters: string[] }
type Saved = Omit<Table, 'counters'> & { rows: number; file: string; sha256: string }
type Manifest = {
  format: string; exportedAt: string; database: string
  migrations: { count: number; last: string | null }
  tables: Saved[]
  storedFiles: number | null
}

// the public tables as the database has them: columns (generated ones left out), primary key, the tables each one links
// to, and the columns that count up (identity or serial), whose counters are moved past the loaded ids afterwards
async function readTables(db: postgres.Sql = sql): Promise<Table[]> {
  const cols = await db<{ table: string; name: string; type: string; counter: boolean }[]>`
    select c.relname as table, a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
      pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname) is not null as counter
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    order by c.relname, a.attnum`
  const keys = await db<{ table: string; name: string }[]>`
    select c.relname as table, a.attname as name
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
      cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
      join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
    where n.nspname = 'public' and i.indisprimary
    order by c.relname, k.pos`
  const links = await db<{ child: string; parent: string }[]>`
    select distinct ch.relname as child, pa.relname as parent
    from pg_constraint f join pg_class ch on ch.oid = f.conrelid join pg_class pa on pa.oid = f.confrelid
      join pg_namespace n on n.oid = ch.relnamespace
    where f.contype = 'f' and n.nspname = 'public'
    order by 1, 2`
  const map = new Map<string, Table>()
  for (const c of cols) {
    if (!map.has(c.table)) map.set(c.table, { name: c.table, columns: [], key: [], parents: [], counters: [] })
    const t = map.get(c.table)!
    t.columns.push({ name: c.name, type: c.type })
    if (c.counter) t.counters.push(c.name)
  }
  for (const k of keys) map.get(k.table)?.key.push(k.name)
  for (const l of links) map.get(l.child)?.parents.push(l.parent)
  return inOrder([...map.values()])
}

// parents before children, so each link already has its record when a row goes in
function inOrder(list: Table[]): Table[] {
  const names = new Set(list.map((t) => t.name)), done = new Set<string>(), out: Table[] = []
  let rest = [...list].sort((a, b) => a.name.localeCompare(b.name))
  while (rest.length) {
    const ready = rest.filter((t) => t.parents.every((p) => done.has(p) || !names.has(p)))
    if (!ready.length) stop(`These tables link to each other (or to themselves) in a loop, which this script can't order yet: ${rest.map((t) => t.name).join(', ')}.`)
    for (const t of ready) { done.add(t.name); out.push(t) }
    rest = rest.filter((t) => !done.has(t.name))
  }
  return out
}

// the database version: how many drizzle migrations ran, and the last one's hash
async function migrations(): Promise<Manifest['migrations']> {
  const [{ exists }] = await sql<{ exists: boolean }[]>`select to_regclass('drizzle.__drizzle_migrations') is not null as exists`
  if (!exists) return { count: 0, last: null }
  const [m] = await sql<{ count: number; last: string | null }[]>`
    select count(*)::int as count, (select hash from drizzle.__drizzle_migrations order by created_at desc, id desc limit 1) as last
    from drizzle.__drizzle_migrations`
  return m
}

// for looking over in a spreadsheet: a cell can't start with = + - @ (the spreadsheet would run it as a formula)
const cell = (v: unknown) => {
  let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const torontoStamp = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Toronto', hour12: false }).slice(0, 16).replace(' ', '-').replace(':', '')
const rowsText = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

const README = `Whissel Hub data export. How to use it: docs/data-migration.md in the repo.

These files hold client data, password hashes and the keys websites use to send leads.
Keep them off email, chat and git, and delete them once the import has been checked.

  <table>.json   what the import loads: one row per line, every id kept
  <table>.csv    the same rows to look over in a spreadsheet. Cells that start with = + - @ get a ' in front so the
                 spreadsheet doesn't run them as formulas. The import never reads these.
  manifest.json  row counts, columns, which tables link to which, checksums, and the database version

To load it into an empty database migrated to the same version:
  pnpm data:import --from=<this folder>            preview, changes nothing
  pnpm data:import --from=<this folder> --write    load

The uploaded files (images, attachments) aren't in here: copy UPLOADS_DIR, or run pnpm storage:to-s3.
`

async function exportData() {
  const skip = new Set((arg('skip') ?? '').split(',').map((s) => s.trim()).filter(Boolean))
  const all = await readTables()
  for (const s of skip) if (!all.some((t) => t.name === s)) stop(`There's no table called ${s}.`)
  const list = all.filter((t) => !skip.has(t.name))
  for (const t of list) for (const p of t.parents) if (skip.has(p)) stop(`${t.name} links to ${p}, so ${p} can't be left out. Leave out ${t.name} too, or keep both.`)

  const out = arg('out') ?? path.join('migration-data', torontoStamp())
  if (existsSync(out) && readdirSync(out).length) stop(`${out} already has files in it. Pick another folder with --out=.`)
  mkdirSync(out, { recursive: true, mode: 0o700 })
  const [{ database }] = await sql<{ database: string }[]>`select current_database() as database`
  const manifest: Manifest = { format: FORMAT, exportedAt: new Date().toISOString(), database, migrations: await migrations(), tables: [], storedFiles: null }
  console.log(`Exporting ${database} (migration ${manifest.migrations.count}) to ${out}`)

  // one snapshot for every table, so a row added while this runs can't leave a link pointing at nothing
  await sql.begin('isolation level repeatable read read only', async (tx) => {
    for (const t of list) {
      // numeric and bigint values are written as text, because JavaScript can't hold every one exactly; the import
      // hands them back to PostgreSQL as they were
      const select = t.columns.map((c) => (/^(numeric|bigint|money)\b/.test(c.type) ? `${q(c.name)}::text as ${q(c.name)}` : q(c.name))).join(', ')
      const order = t.key.length ? ` order by ${t.key.map(q).join(', ')}` : ''
      const file = `${t.name}.json`, hash = createHash('sha256')
      const json = openSync(path.join(out, file), 'w', 0o600), csv = openSync(path.join(out, `${t.name}.csv`), 'w', 0o600)
      const put = (s: string) => { writeSync(json, s); hash.update(s) }
      let rows = 0
      try {
        writeSync(csv, `﻿${t.columns.map((c) => cell(c.name)).join(',')}\n`)
        put('[')
        await tx.unsafe<{ j: string }[]>(`select row_to_json(r)::text as j from (select ${select} from ${q(t.name)}${order}) r`).cursor(500, (batch) => {
          for (const { j } of batch) {
            put(`${rows ? ',' : ''}\n${j}`)
            const row = JSON.parse(j) as Record<string, unknown>
            writeSync(csv, `${t.columns.map((c) => cell(row[c.name])).join(',')}\n`)
            rows++
          }
        })
        put(rows ? '\n]\n' : ']\n')
      } finally {
        closeSync(json)
        closeSync(csv)
      }
      manifest.tables.push({ name: t.name, rows, file, sha256: hash.digest('hex'), columns: t.columns, key: t.key, parents: t.parents })
      console.log(`  ${t.name.padEnd(24)}${String(rows).padStart(8)}`)
    }
    if (list.some((t) => t.name === 'files')) manifest.storedFiles = (await tx<{ n: number }[]>`select count(*)::int as n from files`)[0].n
  })

  writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 })
  writeFileSync(path.join(out, 'README.txt'), README, { mode: 0o600 })
  const total = manifest.tables.reduce((n, t) => n + t.rows, 0)
  console.log(`\nDone: ${total} rows from ${manifest.tables.length} tables${skip.size ? ` (left out: ${[...skip].join(', ')})` : ''}.`)
  if (manifest.storedFiles) console.log(`The ${manifest.storedFiles} stored files themselves aren't in the export: copy UPLOADS_DIR, or run pnpm storage:to-s3.`)
  console.log(`These files hold client data and keys: keep them off email, chat and git, and delete ${out} once the import is checked.`)
}

async function importData() {
  const from = arg('from') ?? stop('Say which export to load: pnpm data:import --from=migration-data/<folder>')
  const mpath = path.join(from, 'manifest.json')
  if (!existsSync(mpath)) stop(`${mpath} isn't there. Point --from at a folder made by pnpm data:export.`)
  const m = JSON.parse(readFileSync(mpath, 'utf8')) as Manifest
  if (m.format !== FORMAT) stop(`${mpath} isn't an export this script can read (format: ${m.format ?? 'none'}).`)

  // the files are whole and exactly as the export wrote them
  for (const t of m.tables) {
    const f = path.join(from, t.file)
    if (!existsSync(f)) stop(`${t.file} is missing from ${from}.`)
    if (sha256(f) !== t.sha256) stop(`${t.file} isn't the file the export wrote (it was changed or cut short). Copy the folder again. To fix data, change it in the hub and export again.`)
  }

  // the target runs the same database version
  const [{ database }] = await sql<{ database: string }[]>`select current_database() as database`
  const target = await migrations()
  if (!target.count) stop(`The database ${database} has no hub tables yet. Run pnpm db:migrate on it first (with DATABASE_URL pointing at it).`)
  if (target.count !== m.migrations.count || target.last !== m.migrations.last) {
    stop(`The database ${database} is at migration ${target.count} and the export at ${m.migrations.count}${target.count === m.migrations.count ? ', but they aren\'t the same migrations' : ''}. Run pnpm db:migrate on both from the same code, then export again.`)
  }

  // every table and column in the export exists in the target
  const tables = await readTables(), byName = new Map(tables.map((t) => [t.name, t]))
  for (const t of m.tables) {
    const tt = byName.get(t.name) ?? stop(`The database ${database} has no ${t.name} table.`)
    const missing = t.columns.filter((c) => !tt.columns.some((x) => x.name === c.name)).map((c) => c.name)
    if (missing.length) stop(`The ${t.name} table in ${database} has no ${missing.join(', ')} column.`)
  }
  const plan = tables.filter((t) => m.tables.some((x) => x.name === t.name)) // the target's order: parents first
  const saved = (name: string) => m.tables.find((x) => x.name === name)!

  const now = new Map<string, number>()
  for (const t of plan) now.set(t.name, (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q(t.name)}`))[0].n)
  console.log(`Export of ${m.database} from ${new Date(m.exportedAt).toLocaleString('en-CA', { timeZone: 'America/Toronto' })} (migration ${m.migrations.count}) → database ${database}\n`)
  console.log(`  ${'table'.padEnd(24)}${'in the export'.padStart(14)}${'in the target now'.padStart(19)}`)
  for (const t of plan) console.log(`  ${t.name.padEnd(24)}${String(saved(t.name).rows).padStart(14)}${String(now.get(t.name)).padStart(19)}`)
  const notInExport = tables.filter((t) => !m.tables.some((x) => x.name === t.name)).map((t) => t.name)
  if (notInExport.length) console.log(`\nNot in the export, so left as they are: ${notInExport.join(', ')}.`)

  // A new database isn't quite empty: some migrations add starting rows (the default QA checklists, and the workflows
  // with their steps and moves, which have fixed ids). Such a table (one nothing links to and that links to nothing, or
  // one of STARTING) may hold rows the export also has (same keys): the export's version of each row replaces them.
  // Rows anywhere else mean the database is already in use (or this export was loaded before), and the import stops
  // rather than mix two hubs' data or undo changes made since.
  const STARTING = new Set(['qa_checklists', 'workflows', 'workflow_versions', 'workflow_steps', 'workflow_transitions'])
  const linked = new Set(tables.flatMap((t) => (t.parents.length ? [t.name, ...t.parents] : [])).filter((n) => !STARTING.has(n)))
  const replace = new Set<string>(), clash: string[] = []
  for (const t of plan) {
    if (!now.get(t.name)) continue
    if (!t.key.length || linked.has(t.name)) { clash.push(`${t.name} (${rowsText(now.get(t.name)!)})`); continue }
    const rows = JSON.parse(readFileSync(path.join(from, saved(t.name).file), 'utf8')) as Record<string, unknown>[]
    const exported = new Set(rows.map((r) => JSON.stringify(t.key.map((c) => (r[c] == null ? null : String(r[c]))))))
    const have = await sql.unsafe<{ k: string }[]>(`select json_build_array(${t.key.map((c) => `${q(c)}::text`).join(', ')})::text as k from ${q(t.name)}`)
    const other = have.filter(({ k }) => !exported.has(JSON.stringify(JSON.parse(k)))).length
    if (other) clash.push(`${t.name} (${rowsText(other)} the export doesn't have)`)
    else replace.add(t.name)
  }
  if (replace.size) console.log(`\nStarting rows the migrations added, replaced by the export's: ${[...replace].join(', ')}.`)
  if (clash.length) {
    stop(`\n${database} already has data in ${clash.join(', ')}. The import only loads into a new database, so two hubs' data can't mix and changes made since an earlier import can't be undone: create a new database, run pnpm db:migrate on it, and import into that.`)
  }
  if (!write) {
    console.log('\nPreview only, nothing changed. Run again with --write to load it.')
    return
  }

  // one transaction: if any row fails (a broken link, a clash), nothing is saved
  let total = 0
  await sql.begin(async (tx) => {
    for (const t of plan) {
      const s = saved(t.name), cols = s.columns.map((c) => q(c.name)).join(', ')
      const rows = JSON.parse(readFileSync(path.join(from, s.file), 'utf8')) as unknown[]
      // PostgreSQL turns the JSON back into each column's type (dates, numbers, lists, JSON) itself
      const rest = s.columns.map((c) => c.name).filter((c) => !t.key.includes(c))
      const onConflict = !replace.has(t.name) ? '' : ` on conflict (${t.key.map(q).join(', ')}) do ${rest.length ? `update set ${rest.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}` : 'nothing'}`
      const insert = `insert into ${q(t.name)} (${cols}) overriding system value select ${cols} from json_populate_recordset(null::${q(t.name)}, $1::text::json)${onConflict}`
      let batch: string[] = [], size = 0
      const flush = async () => {
        if (batch.length) await tx.unsafe(insert, [`[${batch.join(',')}]`])
        batch = []
        size = 0
      }
      for (const r of rows) {
        const one = JSON.stringify(r)
        batch.push(one)
        size += one.length
        if (size > 4_000_000 || batch.length >= 2000) await flush()
      }
      await flush()
      // counting columns carry on after the highest id loaded
      for (const c of t.counters) {
        await tx.unsafe(`select setval(pg_get_serial_sequence($1, $2), coalesce((select max(${q(c)}) from ${q(t.name)}), 0) + 1, false)`, [`public.${q(t.name)}`, c])
      }
      const n = (await tx.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q(t.name)}`))[0].n
      if (n !== s.rows) stop(`${t.name}: ${n} rows went in but the export has ${s.rows}. Nothing was saved.`)
      total += n
      console.log(`  loaded ${t.name}`)
    }
  })
  console.log(`\nDone: ${total} rows in ${plan.length} tables, all ids kept.`)
  if (m.storedFiles) console.log(`Next: the ${m.storedFiles} stored files. Copy UPLOADS_DIR to the new server, or run pnpm storage:to-s3 (docs/data-migration.md).`)
}

const run = process.argv[2] === 'export' ? exportData : process.argv[2] === 'import' ? importData : null
if (!run) {
  console.error('Run pnpm data:export or pnpm data:import (see the top of scripts/data-migration.ts).')
  process.exitCode = 1
  void sql.end()
} else {
  run()
    .catch((e) => {
      const detail = (e as { detail?: string })?.detail
      console.error(e instanceof Stop ? e.message.trim() : `Failed, nothing was saved: ${e instanceof Error ? e.message : e}${detail ? ` (${detail})` : ''}`)
      process.exitCode = 1
    })
    .finally(() => sql.end())
}
