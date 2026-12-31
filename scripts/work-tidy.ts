// One-time tidy of deliverables for the cleaner flow (src/jobs/workTidy.ts says what changes and why). Run after
// pnpm db:migrate (migration 0028).
//   pnpm work:tidy            preview: how many of each change, with examples
//   pnpm work:tidy --write    makes the changes (each logged in status_log with via 'tidy'; safe to run again)
// Options: --client=<slug> (one client only), --list (every change in the preview, not just examples).
import { and, eq } from 'drizzle-orm'
import { clients } from '../src/db/schema'
import { db, pg, dayIn } from '../src/jobs/common'
import { applyTidy, planTidy, type TidyRule } from '../src/jobs/workTidy'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)
const RULES: Record<TidyRule, string> = {
  live: 'Approved or scheduled, with a live URL → Published',
  gbp_due: 'Scheduled GBP posts past their date → Published',
  optimized: 'Optimized → Published',
  unwritten: 'At Writing with no article → Ready to write (approved for writing) or Planned',
}

async function main() {
  const slug = arg('client')
  const one = slug ? (await db.select({ id: clients.id }).from(clients).where(and(eq(clients.slug, slug), eq(clients.active, true))))[0] : undefined
  if (slug && !one) throw new Error(`No active client has the slug “${slug}”.`)
  const changes = await planTidy(db, dayIn(0), one ? { clientIds: [one.id] } : {})
  if (!changes.length) { console.log('Nothing to tidy.'); return }
  for (const [rule, label] of Object.entries(RULES) as [TidyRule, string][]) {
    const mine = changes.filter((c) => c.rule === rule)
    if (!mine.length) continue
    const to = Object.entries(mine.reduce<Record<string, number>>((a, c) => ({ ...a, [c.to]: (a[c.to] ?? 0) + 1 }), {})).map(([s, n]) => `${n} to ${s}`).join(', ')
    console.log(`\n${label}: ${mine.length} (${to})`)
    for (const c of flag('list') ? mine : mine.slice(0, 5)) console.log(`  ${c.client} · ${c.name} (${c.from} → ${c.to})`)
    if (!flag('list') && mine.length > 5) console.log(`  … and ${mine.length - 5} more (--list shows them all)`)
  }
  if (!flag('write')) { console.log(`\nPreview only: ${changes.length} changes. Run again with --write to make them.`); return }
  const done = await applyTidy(db, changes)
  console.log(`\nDone: ${done} of ${changes.length} changed${done < changes.length ? ' (the rest moved since the preview)' : ''}.`)
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }).finally(() => pg.end())
