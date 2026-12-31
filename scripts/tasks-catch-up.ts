// One-time catch-up of a super admin's task board to where the hub is on 31 Dec 2026: closes what's finished, moves
// what isn't being worked on back to To do, renames what changed and adds what's still needed (from CLAUDE.md's
// "Still to do" and the flow cleanup). Tasks are matched by their exact title among the person's own; safe to run again.
//   pnpm tasks:catch-up --user=<username>            preview
//   pnpm tasks:catch-up --user=<username> --write    makes the changes
import { and, eq } from 'drizzle-orm'
import { tasks, users } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'

type Status = 'todo' | 'doing' | 'done'
// existing tasks: [title, new status, new title?, note to add?]
const CHANGES: [string, Status, string?, string?][] = [
  ['Merge Phase 1 and deploy', 'done', undefined, 'Phase 1 is on main and running on the server.'],
  ['Build: publishing to WordPress', 'done', 'Publishing to WordPress: not in the hub', 'Someone is building a separate publishing tool (18 Dec 2026). The hub marks pages published from their live URL.'],
  ['Build: Meta and Google lead-form webhooks', 'todo', undefined, 'Not started. Website forms already work through /api/leads.'],
  ['Build: AIclicks, TikTok and DataForSEO in the nightly pull', 'todo', 'Build: TikTok and DataForSEO in the nightly pull', 'AIclicks is dropped. DataForSEO is the fallback: a source column on stored numbers, rankings, keyword stats and a daily spend cap.'],
  ['Back up uploaded files', 'todo', 'Back up uploaded files, or move them to S3', 'Until files move to S3, back up UPLOADS_DIR with the database. Once the bucket and keys arrive: STORAGE_DRIVER=s3, then pnpm storage:to-s3 --write.'],
]
// new tasks: [title, status, note]
const NEW: [string, Status, string][] = [
  ['Build: cleaner deliverable flow, planning board and strategy checklist', 'done', 'On main since 30 Dec 2026 (d35ad3c): new status track, planning sheets and board, strategy auto-plan, strategy checklist, My work.'],
  ['Build: image library imports (Google Drive, S3) and connector photo tools', 'done', 'Drive import on the Images tab, pnpm library:import from S3, and the connector’s library tools.'],
  ['Deploy the flow cleanup on the server', 'todo', 'git pull, pnpm db:migrate (migration 0028, the new status steps), restart the hub.'],
  ['Run pnpm work:tidy on the server', 'todo', 'After the deploy. Preview first (348 changes locally; the server’s count will differ), then --write. Moves existing deliverables onto the new steps.'],
  ['Run pnpm strategy:plan on the server', 'todo', 'After the deploy. Preview first (541 keywords locally), then --write. Puts strategies approved before the change into the plan as Planned.'],
  ['Turn on the Claude API writer', 'todo', 'Upload the two skills in Agency Hub → Claude skills, set AI_WRITER=on and AI_WRITER_DAILY_USD on the server, give approvers Content calendar: Sign off. Watch the first runs’ cost in ai_runs (docs/ai-writer.md).'],
  ['Roll out the Claude and Grok connector, then turn off the Sheets import', 'todo', 'Turn it on per person in Page access, check Grok’s sign-in on the public address (CONNECTOR_REDIRECT_HOSTS), then SHEETS_SYNC off once every bot saves through it.'],
  ['Fix older article headings, then import the older Docs text', 'todo', 'pnpm docs:fix-headings must first shift the 11 title-less articles and skip ones already in the new layout. Then pnpm docs:import --from=2025-02 --to=2026-10 --undated --write. Both locally, before the data moves.'],
  ['Decide who does QA1 on deliverables by default', 'todo', 'Now anyone with QA sign-off except the writer (Agency Hub → Workflows).'],
]

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

async function main() {
  const username = arg('user'), write = process.argv.includes('--write')
  if (!username) throw new Error('Give --user=<username>, whose board to update.')
  const [me] = await db.select({ id: users.id, role: users.agencyRole }).from(users).where(eq(users.username, username))
  if (!me) throw new Error(`No login called “${username}”.`)
  if (me.role !== 'super_admin') throw new Error('Tasks are super admins only, and this login isn’t one.')
  const mine = await db.select().from(tasks).where(eq(tasks.assigneeId, me.id))
  const has = (title: string) => mine.find((t) => t.title === title)
  let n = 0
  for (const [title, status, rename, note] of CHANGES) {
    const t = has(title)
    if (!t) { if (!rename || !has(rename)) console.log(`  skip: “${title}” isn’t on the board`); continue }
    const notes = note && !(t.notes ?? '').includes(note) ? [t.notes, note].filter(Boolean).join('\n\n') : t.notes
    if (t.status === status && !rename && notes === t.notes) continue
    n++
    console.log(`  ${t.status} → ${status}: ${title}${rename ? ` (renamed “${rename}”)` : ''}`)
    if (write) await db.update(tasks).set({ status, title: rename ?? t.title, notes, updatedAt: new Date(), doneAt: status === 'done' ? (t.doneAt ?? new Date()) : null }).where(and(eq(tasks.id, t.id), eq(tasks.assigneeId, me.id)))
  }
  for (const [title, status, notes] of NEW) {
    if (has(title)) continue
    n++
    console.log(`  new (${status}): ${title}`)
    if (write) await db.insert(tasks).values({ title, status, notes, assigneeId: me.id, createdBy: me.id, doneAt: status === 'done' ? new Date() : null })
  }
  console.log(n ? (write ? `\nDone: ${n} changes.` : `\nPreview only: ${n} changes. Run again with --write to make them.`) : '\nNothing to change: the board is up to date.')
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }).finally(() => pg.end())
