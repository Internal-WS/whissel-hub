// Brings a client's SEO strategy in from a Google Doc: each tab of the doc becomes one strategy section
// (a doc without tabs is split at its main headings). Sections come in team-only; make them client-visible in the hub.
// Stops if a section looks like it holds a password or key.
// Run: pnpm strategy:import --client=<slug> --doc=<Google Doc link> [--write] [--replace]
//   without --write it only previews; --replace swaps out sections the client already has (otherwise it stops).
// Needs the Google sign-in to include Google Docs (pnpm google:token --save). Word files (.docx) can't be read:
// open them in Google Docs and use File → Save as Google Docs first.
/* eslint-disable @typescript-eslint/no-explicit-any -- Docs API JSON is loosely typed */
import { eq } from 'drizzle-orm'
import { clients, strategySections } from '../src/db/schema'
import { db, getJson, pg } from '../src/jobs/common'
import { googleToken } from '../src/jobs/google'
import { docId, flatTabs, toMarkdown } from '../src/jobs/docs'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const write = process.argv.includes('--write'), replace = process.argv.includes('--replace')

async function main() {
  const slug = arg('client'), id = docId(arg('doc') ?? '')
  if (!slug || !id) throw new Error('give --client=<slug> and --doc=<Google Doc link>')
  const client = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!client) throw new Error(`no client "${slug}"`)
  const token = await googleToken('https://www.googleapis.com/auth/documents.readonly')
  let doc: any
  try {
    doc = await getJson(`https://docs.googleapis.com/v1/documents/${id}?includeTabsContent=true`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(300_000) })
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    throw new Error(/^400 .*(not supported|operation)/i.test(m) ? 'this is a Word file, not a Google Doc: open it in Google Docs, use File → Save as Google Docs, and use the new link' : m)
  }

  const sections = toSections(doc)
  console.log(`${client.name}: "${doc.title}" → ${sections.length} sections`)
  for (const s of sections) console.log(`  ${s.title.padEnd(50)} ${s.body.length.toLocaleString()} characters`)
  // like onboarding answers, strategy sections must never hold logins
  const secret = sections.filter((s) => /pass(word|code|key)\s*[:=]|\bpwd\s*[:=]|api[_ ]?key\s*[:=]/i.test(s.body))
  if (secret.length) throw new Error(`these sections look like they contain a password or key, so nothing was saved: ${secret.map((s) => s.title).join(', ')}. Remove it from the doc first.`)
  if (!write) { console.log('Preview only: add --write to save.'); return }

  const existing = await db.select({ id: strategySections.id }).from(strategySections).where(eq(strategySections.clientId, client.id))
  if (existing.length && !replace) throw new Error(`${client.name} already has ${existing.length} strategy sections: add --replace to swap them out`)
  await db.transaction(async (tx) => {
    if (existing.length) await tx.delete(strategySections).where(eq(strategySections.clientId, client.id))
    if (sections.length) await tx.insert(strategySections).values(sections.map((s, i) => ({ clientId: client.id, position: i, title: s.title, body: s.body, clientVisible: false })))
  })
  console.log(`Saved ${sections.length} sections (team-only).`)
}

function toSections(doc: any): { title: string; body: string }[] {
  const tabs = flatTabs(doc.tabs).map((t) => ({ title: String(t.tabProperties?.title ?? '').trim(), md: toMarkdown(t.documentTab) }))
  const real = tabs.filter((t) => t.md.replace(/\s/g, '').length >= 80)
  const out = real.length > 1
    ? real.map((t) => ({ title: tidy(t.title), body: dropTitle(t.md, t.title) }))
    : splitAtHeadings(real[0]?.md ?? '')
  // leave out the title page, the table of contents and export notes
  const filler = (s: { title: string; body: string }, i: number) => /table of contents|export notes|^cover$/i.test(s.title) || (i === 0 && /^(overview|cover|title)$/i.test(s.title) && s.body.length < 400)
  return out.filter((s, i) => s.body.trim() && !filler(s, i))
}

// a doc with one tab: split at the main heading level (the highest one used more than once)
function splitAtHeadings(md: string) {
  const lines = md.split('\n'), level = [1, 2, 3].find((n) => lines.filter((l) => l.startsWith(`${'#'.repeat(n)} `)).length > 1)
  if (!level) return md.trim() ? [{ title: 'Strategy', body: md.trim() }] : []
  const out: { title: string; body: string[] }[] = []
  for (const l of lines) {
    if (l.startsWith(`${'#'.repeat(level)} `)) out.push({ title: tidy(l.slice(level + 1)), body: [] })
    else if (out.length) out.at(-1)!.body.push(l)
    else if (l.trim()) { out.push({ title: 'Overview', body: [l] }) }
  }
  return out.map((s) => ({ title: s.title, body: s.body.join('\n').trim() }))
}

// "Phase 3: Brand Voice and Messaging" stays as written; just trim stray markup
const tidy = (t: string) => t.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Section'
// the tab usually repeats its own name as the first heading
function dropTitle(md: string, title: string) {
  const lines = md.split('\n'), first = lines.findIndex((l) => l.trim())
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (first >= 0 && /^#{1,6} /.test(lines[first]) && norm(lines[first]).includes(norm(title).slice(0, 12))) lines.splice(first, 1)
  return lines.join('\n').trim()
}

main().catch((e) => { console.error(`Failed: ${e instanceof Error ? e.message : e}`); process.exitCode = 1 }).finally(() => pg.end())
