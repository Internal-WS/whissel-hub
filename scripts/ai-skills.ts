// Uploads the agency's writing skills to the Claude API account the hub uses (ANTHROPIC_API_KEY), for the Claude API
// writer (src/lib/aiWriter.ts, docs/ai-writer.md). Export each skill from claude.ai as a folder (or unzip it): the folder
// holds SKILL.md and anything it refers to.
//   pnpm ai:skills list                                   the account's own skills, with their ids
//   pnpm ai:skills upload <folder>                        a new skill; prints the id for .env
//   pnpm ai:skills upload <folder> --skill=<skill id>     a new version of one already uploaded (the writer uses the latest)
// Then in .env on the server: AI_SKILL_WRITING=<ai-content-creation's id>.
import 'dotenv/config'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import Anthropic, { toFile } from '@anthropic-ai/sdk'
import { anthropicOptions, apiKey } from '../src/lib/writerEnv'

const [cmd, folder] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

// every file under the folder, skipping hidden ones (.DS_Store, .git)
async function filesIn(dir: string, rel = ''): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const r = path.join(rel, e.name)
    if (e.isDirectory()) out.push(...(await filesIn(dir, r)))
    else if (e.isFile()) out.push(r)
  }
  return out
}

async function main() {
  if (!apiKey()) throw new Error('ANTHROPIC_API_KEY isn’t in .env.')
  const api = new Anthropic(anthropicOptions())
  if (cmd === 'list') {
    for await (const s of api.skills.list({ source: 'custom' })) console.log(`${s.id}  ${s.display_name ?? ''}  (latest version ${s.latest_version_id})`)
    return
  }
  if (cmd !== 'upload' || !folder) {
    console.log('pnpm ai:skills list | pnpm ai:skills upload <folder> [--skill=<skill id>]')
    process.exit(1)
  }
  const dir = path.resolve(folder)
  if (!(await stat(dir)).isDirectory()) throw new Error(`${folder} isn’t a folder.`)
  const names = await filesIn(dir)
  if (!names.includes('SKILL.md')) throw new Error(`${folder} has no SKILL.md at its top.`)
  // the API wants every file inside one top-level folder, named after the skill's folder
  const top = path.basename(dir)
  const files = await Promise.all(names.map(async (n) => toFile(await readFile(path.join(dir, n)), `${top}/${n.split(path.sep).join('/')}`)))
  console.log(`Uploading ${files.length} file${files.length === 1 ? '' : 's'} from ${top}…`)
  const id = flag('skill')
  if (id) {
    const v = await api.skills.versions.create(id, { files })
    console.log(`New version of ${id}: ${v.id}. The writer uses the latest version from now on.`)
  } else {
    const s = await api.skills.create({ files, display_name: top })
    console.log(`Uploaded as ${s.id}.\nPut it in .env on the server as AI_SKILL_WRITING=${s.id} (the writing skill), then restart the hub.`)
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
