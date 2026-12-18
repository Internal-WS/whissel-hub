// Bring the article text in from the deliverables' Google Docs (see docs.ts).
// Run: pnpm docs:import [--from=2026-11] [--to=2026-12] [--undated] [--client=<slug>] [--write]   (without --write it only previews)
//   --undated also reads the deliverables that have no month
import { pg } from './common'
import { syncDocs } from './docs'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]
const write = process.argv.includes('--write'), from = arg('from') ?? process.env.DOCS_FROM ?? ''

async function main() {
  const r = await syncDocs({ write, from, to: arg('to'), undated: process.argv.includes('--undated'), only: arg('client'), log: console.log })
  console.log(`${write ? 'Done' : 'Preview only (add --write to save)'}: ${r.read} docs read, ${r.updated} deliverables ${write ? 'updated' : 'would change'}${r.keptHubEdits ? ` (${r.keptHubEdits} edited in the hub: only their empty fields)` : ''}.`)
  if (r.failed.length) console.log(`Couldn't read ${r.failed.length}:\n${r.failed.slice(0, 20).map((f) => `  ${f.title}: ${f.why}`).join('\n')}`)
}
main().catch((e) => { console.error(`Failed: ${e instanceof Error ? e.message : e}`); process.exitCode = 1 }).finally(() => pg.end())
