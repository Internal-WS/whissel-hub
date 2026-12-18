// One-off fix for articles imported from Google Docs before deliverables had an H1 field (migration 0018). The import
// used to keep the doc's title as a # heading at the top of the article, which the hub shows as an H2, and every section
// one level too small (## = H3). This moves the title into the H1 (a deliverable that already has one keeps it) and the
// other headings up a level, the way the import does it now (takeTitle and headingsIn in src/lib/article.ts).
// - Only SEO articles that open with a # heading and whose text came from an import. An article saved in the hub's
//   editor is listed instead, to fix by hand: its headings may already have been changed there.
// - Words, images and links stay as they are. The History and the imported/edited times are left alone, so the nightly
//   import treats each deliverable as it did before.
// Run: pnpm docs:fix-headings [--client=<slug>] [--write]   (without --write it only previews)
import { and, eq, isNotNull } from 'drizzle-orm'
import { clients, contentItems } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { articleDoc, headingsIn, takeTitle } from '../src/lib/article'
import { SEO_KINDS } from '../src/lib/format'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const write = process.argv.includes('--write')

async function main() {
  const only = arg('client')
  const rows = await db.select({
    id: contentItems.id, kind: contentItems.kind, title: contentItems.title, keyword: contentItems.keyword, h1: contentItems.h1,
    content: contentItems.content, contentJson: contentItems.contentJson, slug: clients.slug,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(isNotNull(contentItems.content), only ? eq(clients.slug, only) : undefined))

  const fix: { id: string; content: string | null; h1: string; tookH1: boolean }[] = []
  const editor: string[] = [], samples: string[] = []
  for (const r of rows) {
    if (!SEO_KINDS.includes(r.kind) || r.kind === 'gbp' || !r.content) continue
    const { title, rest } = takeTitle(r.content)
    if (!title) continue
    const name = `${r.slug}: ${r.title || r.keyword || r.id}`
    if (articleDoc(r)) { editor.push(`  ${name} (${r.id})`); continue }
    const content = headingsIn(rest).trim() || null
    fix.push({ id: r.id, content, h1: r.h1 || title, tookH1: !r.h1 })
    if (samples.length < 3) {
      const firstHeading = (md: string | null) => md?.split('\n').find((l) => /^#{1,6}\s/.test(l)) ?? '(none)'
      samples.push(`  ${name}\n    H1: ${r.h1 || title}\n    first heading before: ${firstHeading(rest)}   after: ${firstHeading(content)} (one # less = one level up)`)
    }
  }

  console.log(`${fix.length} articles open with their title as a heading and came from an import: ${write ? '' : 'would be '}fixed.`)
  console.log(`  ${fix.filter((f) => f.tookH1).length} get their H1 from that heading; ${fix.filter((f) => !f.tookH1).length} already had an H1, which is kept.`)
  if (samples.length) console.log(`For example:\n${samples.join('\n')}`)
  if (editor.length) console.log(`\n${editor.length} were saved in the hub's editor, so they're left as they are (fix them by hand):\n${editor.slice(0, 30).join('\n')}${editor.length > 30 ? `\n  …and ${editor.length - 30} more` : ''}`)
  if (!write) { console.log('\nPreview only: add --write to save.'); return }

  await db.transaction(async (tx) => {
    for (const f of fix) await tx.update(contentItems).set({ content: f.content, contentJson: null, h1: f.h1 }).where(eq(contentItems.id, f.id))
  })
  console.log('\nDone.')
}

main().catch((e) => { console.error(`Failed: ${e instanceof Error ? e.message : e}`); process.exitCode = 1 }).finally(() => pg.end())
