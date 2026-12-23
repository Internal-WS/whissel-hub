// The agency's Claude skills, kept in the hub (Agency Hub → Claude skills, src/app/agency/skills) and sent to the Claude
// API account the hub uses (ANTHROPIC_API_KEY, and ANTHROPIC_WORKSPACE_ID for an organization-wide key), which needs its
// own copy to run them. Each upload is a version: its files are stored here (ai_skill_versions.files) and sent on; the
// writer uses the skill marked for writing at its current version (writingSkillRef). Tables: migration 0024.
import { createHash } from 'node:crypto'
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import Anthropic, { toFile } from '@anthropic-ai/sdk'
import { db } from '@/db'
import { aiSkills, aiSkillVersions, type SkillFile } from '@/db/schema'
import { anthropicOptions, apiKey, writingSkill } from './writerEnv'

export const MAX_FILES = 300, MAX_BYTES = 8 * 1024 * 1024 // the Claude API's limit for one skill is 8 MB
export class SkillError extends Error {}

let anthropic: Anthropic | null = null
const api = () => (anthropic ??= new Anthropic(anthropicOptions()))

// the API's own reason (never holds the key), or a short fallback
export function apiMessage(e: unknown): string {
  if (e instanceof Anthropic.APIError) {
    const m = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message
    return `The Claude API said (${e.status ?? 'no status'}): ${typeof m === 'string' && m.trim() ? m.trim().slice(0, 400) : 'no reason given'}`
  }
  if (e instanceof SkillError) return e.message
  return 'The Claude API couldn’t be reached. Try again in a minute.'
}

// SKILL.md's frontmatter: name and description
export function frontmatter(md: string): { name?: string; description?: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return {}
  const out: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(name|description):\s*(.*)$/)
    if (kv) out[kv[1]] = kv[2].trim().replace(/^(['"])([\s\S]*)\1$/, '$2')
  }
  return out
}

// a folder or .zip's files, as uploaded: drop hidden files and the folder around everything, check what's left
export function packFiles(entries: { path: string; data: Uint8Array }[]) {
  const clean = entries
    .map((e) => ({ path: e.path.replace(/\\/g, '/').replace(/^\/+/, ''), data: e.data }))
    .filter((e) => e.path && !e.path.endsWith('/') && !e.path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX'))
  if (clean.some((e) => e.path.split('/').some((p) => p === '..' || p === ''))) throw new SkillError('A file in it has a path that isn’t allowed.')
  // strip folders that wrap everything (ai-content-creation/… or skills/ai-content-creation/…) until SKILL.md is at the top
  let files = clean, top = ''
  while (!files.some((f) => f.path === 'SKILL.md')) {
    const first = files[0]?.path.split('/')[0]
    if (!first || !files.every((f) => f.path.startsWith(`${first}/`))) break
    top = first
    files = files.map((f) => ({ ...f, path: f.path.slice(first.length + 1) }))
  }
  const skillMd = files.find((f) => f.path === 'SKILL.md')
  if (!skillMd) throw new SkillError('There’s no SKILL.md at the top of the skill’s folder.')
  if (files.length > MAX_FILES) throw new SkillError(`That’s ${files.length} files; a skill can have up to ${MAX_FILES}.`)
  const bytes = files.reduce((n, f) => n + f.data.byteLength, 0)
  if (bytes > MAX_BYTES) throw new SkillError(`That’s ${(bytes / 1048576).toFixed(1)} MB; a skill can be up to 8 MB.`)
  files.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
  const fm = frontmatter(Buffer.from(skillMd.data).toString('utf8'))
  const hash = createHash('sha256')
  for (const f of files) hash.update(f.path).update('\0').update(f.data)
  const stored: SkillFile[] = files.map((f) => ({ path: f.path, size: f.data.byteLength, b64: Buffer.from(f.data).toString('base64') }))
  return { files: stored, bytes, sha256: hash.digest('hex'), name: fm.name || top || 'skill', description: fm.description ?? null }
}

// the folder name the Claude API wants every file inside (lowercase, hyphens)
const folderName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'skill'

// send one stored version to the Claude API: the skill's first upload makes the skill there, later ones a new version.
// Saves the API's ids, or its reason when it refuses.
export async function sendVersion(versionId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [row] = await db.select({ v: aiSkillVersions, s: aiSkills }).from(aiSkillVersions)
    .innerJoin(aiSkills, eq(aiSkills.id, aiSkillVersions.skillId)).where(eq(aiSkillVersions.id, versionId))
  if (!row?.v.files?.length) return { ok: false, error: 'That version has no files stored in the hub.' }
  if (!apiKey()) {
    const error = 'ANTHROPIC_API_KEY isn’t in .env on this server.'
    await db.update(aiSkillVersions).set({ syncError: error }).where(eq(aiSkillVersions.id, versionId))
    return { ok: false, error }
  }
  const dir = folderName(row.s.name)
  try {
    const files = await Promise.all(row.v.files.map((f) => toFile(Buffer.from(f.b64, 'base64'), `${dir}/${f.path}`)))
    if (row.s.anthropicId) {
      const v = await api().skills.versions.create(row.s.anthropicId, { files })
      await db.update(aiSkillVersions).set({ anthropicVersion: v.id, syncError: null }).where(eq(aiSkillVersions.id, versionId))
    } else {
      const s = await api().skills.create({ files, display_name: row.s.name })
      await db.update(aiSkills).set({ anthropicId: s.id }).where(eq(aiSkills.id, row.s.id))
      await db.update(aiSkillVersions).set({ anthropicVersion: s.latest_version_id, syncError: null }).where(eq(aiSkillVersions.id, versionId))
    }
    return { ok: true }
  } catch (e) {
    if (!(e instanceof Anthropic.APIError)) console.error('[skills] sending failed', e)
    const error = apiMessage(e)
    await db.update(aiSkillVersions).set({ syncError: error }).where(eq(aiSkillVersions.id, versionId))
    return { ok: false, error }
  }
}

// an existing skill on the Claude API (made in the Console), by its id: checks the hub's key can reach it
export async function lookUpSkill(id: string) {
  const s = await api().skills.retrieve(id)
  return { id: s.id, name: s.display_name, latestVersion: s.latest_version_id }
}

// does the hub's key work (and reach its workspace)? Lists one skill to find out.
export async function testConnection(): Promise<string> {
  if (!apiKey()) throw new SkillError('ANTHROPIC_API_KEY isn’t in .env on this server.')
  let n = 0
  for await (const s of api().skills.list({ source: 'custom' })) { void s; if (++n >= 50) break }
  return `Connected to the Claude API. ${n === 50 ? '50 or more' : n} of the account’s own skill${n === 1 ? '' : 's'} can be reached with this key.`
}

// the skill the writer uses: the one marked for writing, at its current version ('latest' unless someone went back to
// an older one), else AI_SKILL_WRITING in .env (the setup before this page existed)
export async function writingSkillRef(): Promise<{ skill_id: string; version: string; name: string } | null> {
  const [s] = await db.select().from(aiSkills).where(and(eq(aiSkills.use, 'writing'), isNotNull(aiSkills.anthropicId)))
  if (s?.anthropicId) {
    const sent = await db.select({ id: aiSkillVersions.id, anthropicVersion: aiSkillVersions.anthropicVersion }).from(aiSkillVersions)
      .where(and(eq(aiSkillVersions.skillId, s.id), isNotNull(aiSkillVersions.anthropicVersion))).orderBy(desc(aiSkillVersions.number))
    const cur = sent.find((v) => v.id === s.currentVersionId)
    const version = !cur || cur.id === sent[0]?.id ? 'latest' : cur.anthropicVersion!
    return { skill_id: s.anthropicId, version, name: s.name }
  }
  const env = writingSkill()
  return env ? { skill_id: env, version: 'latest', name: 'AI_SKILL_WRITING in .env' } : null
}
