// Puts approved strategies' content calendars into the plan, for strategies approved before the hub did this itself on
// approval (src/lib/strategyPlan.ts says what is added and how it's dated). Only keywords a client doesn't have yet.
//   pnpm strategy:plan            preview: what each client would get, by month
//   pnpm strategy:plan --write    adds them as Planned (each logged in its History; safe to run again)
// Options: --client=<slug> (one client only), --list (every keyword in the preview, not just the counts).
import { and, asc, eq, inArray } from 'drizzle-orm'
import { clients, strategyRounds } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { planFromStrategy, type PlannedRow } from '../src/lib/strategyPlan'
import { monthLabel } from '../src/lib/seo'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)

async function main() {
  const slug = arg('client'), write = flag('write')
  const approved = db.selectDistinct({ id: strategyRounds.clientId }).from(strategyRounds).where(eq(strategyRounds.status, 'approved'))
  const list = await db.select({ id: clients.id, name: clients.name, slug: clients.slug }).from(clients)
    .where(and(eq(clients.active, true), inArray(clients.id, approved), slug ? eq(clients.slug, slug) : undefined)).orderBy(asc(clients.name))
  if (slug && !list.length) throw new Error(`No active client with the slug “${slug}” has an approved strategy.`)
  let total = 0
  for (const c of list) {
    const { round, rows } = write
      ? await db.transaction((tx) => planFromStrategy(tx, c.id, { write: true }))
      : await planFromStrategy(db, c.id, { write: false })
    if (!rows.length) { console.log(`${c.name}: nothing to add${round ? ` (version ${round})` : ''}`); continue }
    total += rows.length
    const months = Object.entries(rows.reduce<Record<string, PlannedRow[]>>((a, r) => ({ ...a, [r.period]: [...(a[r.period] ?? []), r] }), {}))
    console.log(`\n${c.name} (strategy version ${round}): ${rows.length} ${write ? 'added' : 'to add'}`)
    for (const [m, rs] of months) {
      console.log(`  ${monthLabel(m)}: ${rs.length}`)
      if (flag('list')) for (const r of rs) console.log(`    ${r.publishDate} · ${r.kind} · ${r.keyword}${r.refresh ? ' (refresh)' : ''}`)
    }
  }
  console.log(write ? `\nDone: ${total} keywords added as Planned.` : `\nPreview only: ${total} keywords would be added. Run again with --write to add them.`)
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }).finally(() => pg.end())
