'use server'
// Claude skills: upload a skill's folder (or .zip) as a new skill or a new version, send it to the Claude API, choose the
// one the writer uses and which version, link a skill already made in the Console, test the connection. Super admins
// only: every action checks that first and logs what it changed (src/lib/audit.ts). The work itself is in src/lib/skills.ts.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, desc, eq, isNotNull, max } from 'drizzle-orm'
import { z } from 'zod'
import { unzipSync } from 'fflate'
import { db } from '@/db'
import { aiSkills, aiSkillVersions } from '@/db/schema'
import { requireSuperAdmin } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { audit } from '@/lib/audit'
import { MAX_BYTES, SkillError, apiMessage, lookUpSkill, packFiles, sendVersion, testConnection } from '@/lib/skills'

const PAGE = '/agency/skills'
const done = (msg: string): never => { revalidatePath(PAGE); revalidatePath('/seo', 'layout'); redirect(withFlash(PAGE, 'ok', msg)) }
const fail = (msg: string): never => { revalidatePath(PAGE); redirect(withFlash(PAGE, 'err', msg)) }
const isId = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success

// the uploaded files: a folder (each file's name is its path inside the folder) or one .zip
async function readUpload(fd: FormData) {
  const uploads = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0)
  if (!uploads.length) throw new SkillError('Choose the skill’s folder or its .zip first.')
  if (uploads.reduce((n, f) => n + f.size, 0) > MAX_BYTES * 2) throw new SkillError('That’s too big for a skill (up to 8 MB).')
  if (uploads.length === 1 && /\.(zip|skill)$/i.test(uploads[0].name)) {
    let entries: Record<string, Uint8Array>
    try { entries = unzipSync(new Uint8Array(await uploads[0].arrayBuffer())) } catch { throw new SkillError('That .zip couldn’t be opened.') }
    return packFiles(Object.entries(entries).map(([path, data]) => ({ path, data })))
  }
  return packFiles(await Promise.all(uploads.map(async (f) => ({ path: f.name, data: new Uint8Array(await f.arrayBuffer()) }))))
}

// a new skill, or (with `skill`) a new version of one; it becomes the version in use and is sent to the Claude API
export async function uploadSkill(fd: FormData) {
  const me = await requireSuperAdmin()
  const skillId = fd.get('skill')
  let pack: Awaited<ReturnType<typeof readUpload>>
  try { pack = await readUpload(fd) } catch (e) { return fail(e instanceof SkillError ? e.message : 'Those files couldn’t be read.') }
  let skill: typeof aiSkills.$inferSelect | undefined
  if (skillId) {
    if (!isId(skillId)) return fail('That skill was not found.')
    ;[skill] = await db.select().from(aiSkills).where(eq(aiSkills.id, skillId))
    if (!skill) return fail('That skill was not found.')
    const [last] = await db.select({ sha256: aiSkillVersions.sha256 }).from(aiSkillVersions).where(eq(aiSkillVersions.skillId, skill.id)).orderBy(desc(aiSkillVersions.number)).limit(1)
    if (last?.sha256 === pack.sha256) return fail(`Nothing changed: those files are the same as ${skill.name}’s latest version.`)
  } else {
    ;[skill] = await db.insert(aiSkills).values({ name: pack.name.slice(0, 120), createdBy: me.id }).returning()
  }
  const [{ n }] = await db.select({ n: max(aiSkillVersions.number) }).from(aiSkillVersions).where(eq(aiSkillVersions.skillId, skill!.id))
  const [v] = await db.insert(aiSkillVersions).values({
    skillId: skill!.id, number: (n ?? 0) + 1, description: pack.description, files: pack.files, fileCount: pack.files.length,
    bytes: pack.bytes, sha256: pack.sha256, uploadedBy: me.id,
  }).returning({ id: aiSkillVersions.id, number: aiSkillVersions.number })
  const sent = await sendVersion(v.id)
  if (sent.ok) await db.update(aiSkills).set({ currentVersionId: v.id }).where(eq(aiSkills.id, skill!.id))
  await audit(me, 'skill.upload', null, { skill: skill!.name, version: v.number, files: pack.files.length, sent: sent.ok })
  if (!sent.ok) return fail(`${skill!.name} version ${v.number} is saved in the hub but wasn’t sent to the Claude API. ${sent.error}`)
  done(`${skill!.name} version ${v.number} uploaded and sent to the Claude API${skill!.use === 'writing' ? '. The writer uses it from now on.' : '.'}`)
}

// try sending a version again (after fixing the key, the workspace or the files)
export async function resendVersion(versionId: string) {
  const me = await requireSuperAdmin()
  if (!isId(versionId)) return fail('That version was not found.')
  const [row] = await db.select({ v: aiSkillVersions, s: aiSkills }).from(aiSkillVersions).innerJoin(aiSkills, eq(aiSkills.id, aiSkillVersions.skillId)).where(eq(aiSkillVersions.id, versionId))
  if (!row) return fail('That version was not found.')
  if (row.v.anthropicVersion) return fail('That version is already on the Claude API.')
  const sent = await sendVersion(versionId)
  // the newest version that reaches the API becomes the one in use
  if (sent.ok) {
    const [newest] = await db.select({ id: aiSkillVersions.id }).from(aiSkillVersions).where(and(eq(aiSkillVersions.skillId, row.s.id), isNotNull(aiSkillVersions.anthropicVersion))).orderBy(desc(aiSkillVersions.number)).limit(1)
    if (newest?.id === versionId) await db.update(aiSkills).set({ currentVersionId: versionId }).where(eq(aiSkills.id, row.s.id))
  }
  await audit(me, 'skill.resend', null, { skill: row.s.name, version: row.v.number, sent: sent.ok })
  if (!sent.ok) return fail(sent.error)
  done(`${row.s.name} version ${row.v.number} sent to the Claude API.`)
}

// the version the hub uses: going back to an older one, or forward again
export async function useVersion(versionId: string) {
  const me = await requireSuperAdmin()
  if (!isId(versionId)) return fail('That version was not found.')
  const [row] = await db.select({ v: aiSkillVersions, s: aiSkills }).from(aiSkillVersions).innerJoin(aiSkills, eq(aiSkills.id, aiSkillVersions.skillId)).where(eq(aiSkillVersions.id, versionId))
  if (!row) return fail('That version was not found.')
  if (!row.v.anthropicVersion) return fail('That version isn’t on the Claude API yet: send it first.')
  await db.update(aiSkills).set({ currentVersionId: versionId }).where(eq(aiSkills.id, row.s.id))
  await audit(me, 'skill.version', null, { skill: row.s.name, version: row.v.number })
  done(`${row.s.name} now uses version ${row.v.number}.`)
}

// the skill the Claude API writer uses (one at a time)
export async function useForWriting(skillId: string) {
  const me = await requireSuperAdmin()
  if (!isId(skillId)) return fail('That skill was not found.')
  const [s] = await db.select().from(aiSkills).where(eq(aiSkills.id, skillId))
  if (!s) return fail('That skill was not found.')
  if (!s.anthropicId || !s.currentVersionId) return fail(`${s.name} isn’t on the Claude API yet: send a version first.`)
  await db.transaction(async (tx) => {
    await tx.update(aiSkills).set({ use: null }).where(eq(aiSkills.use, 'writing'))
    await tx.update(aiSkills).set({ use: 'writing' }).where(eq(aiSkills.id, s.id))
  })
  await audit(me, 'skill.use', null, { skill: s.name, use: 'writing' })
  done(`The writer uses ${s.name} from now on.`)
}

export async function stopUsing(skillId: string) {
  const me = await requireSuperAdmin()
  if (!isId(skillId)) return fail('That skill was not found.')
  const [s] = await db.update(aiSkills).set({ use: null }).where(eq(aiSkills.id, skillId)).returning()
  if (!s) return fail('That skill was not found.')
  await audit(me, 'skill.use', null, { skill: s.name, use: null })
  done(`${s.name} is no longer used by the writer.`)
}

// a skill already on the Claude API (made in the Console), by its skill_… id. Its files stay there; upload its folder
// here later to keep its versions in the hub.
export async function linkSkill(fd: FormData) {
  const me = await requireSuperAdmin()
  const id = String(fd.get('anthropic_id') ?? '').trim()
  if (!/^skill_[A-Za-z0-9]{6,}$/.test(id)) return fail('Paste the skill’s id from the Console: it starts with skill_.')
  const [already] = await db.select({ name: aiSkills.name }).from(aiSkills).where(eq(aiSkills.anthropicId, id))
  if (already) return fail(`That skill is already here as ${already.name}.`)
  let found: Awaited<ReturnType<typeof lookUpSkill>>
  try { found = await lookUpSkill(id) } catch (e) { return fail(`That skill couldn’t be reached with the hub’s API key. ${apiMessage(e)}`) }
  const [s] = await db.insert(aiSkills).values({ name: (found.name || id).slice(0, 120), anthropicId: found.id, createdBy: me.id }).returning()
  const [v] = await db.insert(aiSkillVersions).values({ skillId: s.id, number: 1, anthropicVersion: found.latestVersion, uploadedBy: me.id }).returning({ id: aiSkillVersions.id })
  await db.update(aiSkills).set({ currentVersionId: v.id }).where(eq(aiSkills.id, s.id))
  await audit(me, 'skill.link', null, { skill: s.name, id: found.id })
  done(`${s.name} linked from the Console.`)
}

// takes a skill off this page (it stays on the Claude API account, where the Console can delete it)
export async function removeSkill(skillId: string) {
  const me = await requireSuperAdmin()
  if (!isId(skillId)) return fail('That skill was not found.')
  const [s] = await db.select().from(aiSkills).where(eq(aiSkills.id, skillId))
  if (!s) return fail('That skill was not found.')
  if (s.use) return fail(`${s.name} is used by the writer: choose another skill for writing first.`)
  await db.delete(aiSkills).where(eq(aiSkills.id, s.id))
  await audit(me, 'skill.remove', null, { skill: s.name, id: s.anthropicId })
  done(`${s.name} removed from the hub. It’s still on the Claude API account.`)
}

export async function checkConnection() {
  await requireSuperAdmin()
  let msg: string
  try { msg = await testConnection() } catch (e) { return fail(apiMessage(e)) }
  done(msg)
}
