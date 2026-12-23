import { asc, desc, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { aiSkills, aiSkillVersions, users } from '@/db/schema'
import { requireSuperAdminPage } from '@/lib/perm'
import { apiKey, workspaceId, writerOn } from '@/lib/writerEnv'
import { writingSkillRef } from '@/lib/skills'
import { fmtBytes, longDay } from '@/lib/format'
import { personName } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { Submit } from '@/components/Buttons'
import { SkillUpload } from '@/components/SkillUpload'
import { checkConnection, linkSkill, removeSkill, resendVersion, stopUsing, uploadSkill, useForWriting, useVersion } from './actions'

// The agency's Claude skills, kept in the hub and sent to the Claude API account it uses (src/lib/skills.ts). Super
// admins only. The Claude API writer uses the skill marked for writing, at the version chosen here.
export default async function Skills() {
  await requireSuperAdminPage()
  const [skills, versions, ref] = await Promise.all([
    db.select().from(aiSkills).orderBy(asc(aiSkills.createdAt)),
    db.select({
      id: aiSkillVersions.id, skillId: aiSkillVersions.skillId, number: aiSkillVersions.number, description: aiSkillVersions.description,
      fileCount: aiSkillVersions.fileCount, bytes: aiSkillVersions.bytes, anthropicVersion: aiSkillVersions.anthropicVersion,
      syncError: aiSkillVersions.syncError, uploadedBy: aiSkillVersions.uploadedBy, uploadedAt: aiSkillVersions.uploadedAt,
    }).from(aiSkillVersions).orderBy(desc(aiSkillVersions.number)),
    writingSkillRef(),
  ])
  const current = skills.map((s) => s.currentVersionId).filter((x): x is string => !!x)
  const [files, people] = await Promise.all([
    current.length ? db.select({ id: aiSkillVersions.id, files: aiSkillVersions.files }).from(aiSkillVersions).where(inArray(aiSkillVersions.id, current)) : [],
    db.select({ id: users.id, name: users.name, username: users.username, email: users.email }).from(users),
  ])
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || '—'
  const skillMd = (versionId: string | null) => {
    const f = files.find((x) => x.id === versionId)?.files?.find((x) => x.path === 'SKILL.md')
    return f ? Buffer.from(f.b64, 'base64').toString('utf8') : null
  }
  const fileList = (versionId: string | null) => files.find((x) => x.id === versionId)?.files ?? null
  const fromEnv = ref && !skills.some((s) => s.use === 'writing')

  return (
    <>
      <PageHead title="Claude skills" />
      <p className="sm mb-5 max-w-3xl">
        The agency’s skills for Claude, kept here and sent to the Claude API account the hub uses (it needs its own copy to run them).
        Every upload is a new version; the writer uses the skill marked for writing, at the version in use. Going back to an older version takes one click.
      </p>

      <section className="panel mb-5 grid gap-3">
        <h2 className="m-0">Connection</h2>
        <div className="flex flex-wrap gap-2">
          <span className={`pill ${apiKey() ? 'pill-green' : 'pill-red'}`}>API key {apiKey() ? 'set' : 'missing'}</span>
          <span className={`pill ${workspaceId() ? 'pill-green' : ''}`}>Workspace id {workspaceId() ? 'set' : 'not set'}</span>
          <span className={`pill ${writerOn() ? 'pill-green' : 'pill-amber'}`}>Writer {writerOn() ? 'on' : 'off on this server'}</span>
          <span className={`pill ${ref ? 'pill-green' : 'pill-amber'}`}>{ref ? `Writing with ${ref.name}` : 'No writing skill chosen'}</span>
        </div>
        <p className="sm m-0 max-w-3xl">
          The key (ANTHROPIC_API_KEY) and, for a key made for the whole organization rather than inside a workspace, the workspace id
          (ANTHROPIC_WORKSPACE_ID) live in .env on the server. Skills belong to a workspace, so they’re sent to the one the key reaches.
          {fromEnv ? ' The writer is using AI_SKILL_WRITING from .env until a skill here is marked for writing.' : ''}
        </p>
        <form action={checkConnection}><Submit className="btn">Test connection</Submit></form>
      </section>

      <section className="panel mb-5 grid gap-3">
        <h2 className="m-0">Add a skill</h2>
        <p className="sm m-0">Upload the skill’s folder (SKILL.md at its top, with its references and scripts) or its .zip. It’s sent to the Claude API straight away.</p>
        <SkillUpload action={uploadSkill} label="Upload new skill" />
        <form action={linkSkill} className="flex flex-wrap items-center gap-2">
          <span className="sm">Or link one already in the Claude Console:</span>
          <input name="anthropic_id" placeholder="skill_…" className="w-72" required />
          <Submit className="btn">Link</Submit>
        </form>
      </section>

      {skills.length === 0 && <p className="sm">No skills here yet.</p>}
      {skills.map((s) => {
        const vs = versions.filter((v) => v.skillId === s.id)
        const cur = vs.find((v) => v.id === s.currentVersionId)
        const md = skillMd(s.currentVersionId), list = fileList(s.currentVersionId)
        return (
          <section key={s.id} className="panel mb-5 grid gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1">
                <h2 className="m-0 flex flex-wrap items-center gap-2">{s.name}{s.use === 'writing' && <span className="pill pill-green">Used by the writer</span>}</h2>
                <span className="sm">{s.anthropicId ?? 'Not on the Claude API yet'}{cur ? ` · version ${cur.number} in use` : ''}</span>
                {cur?.description && <p className="sm m-0 max-w-3xl">{cur.description.length > 300 ? `${cur.description.slice(0, 300)}…` : cur.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {s.use === 'writing'
                  ? <form action={stopUsing.bind(null, s.id)}><Submit className="btn" confirm={`Stop the writer using ${s.name}? Queued keywords wait until another skill is chosen.`}>Stop using for writing</Submit></form>
                  : <form action={useForWriting.bind(null, s.id)}><Submit className="btn btn-primary">Use for writing</Submit></form>}
                {!s.use && <form action={removeSkill.bind(null, s.id)}><Submit className="btn" confirm={`Remove ${s.name} from the hub? Its versions here are deleted; it stays on the Claude API account.`}>Remove</Submit></form>}
              </div>
            </div>

            <div className="grid gap-2">
              <span className="sm">New version: upload the whole folder again, with the changes.</span>
              <SkillUpload action={uploadSkill} skill={s.id} label="Upload new version" />
            </div>

            <div className="overflow-x-auto"><table className="table">
              <thead><tr><th>Version</th><th>Uploaded</th><th>Files</th><th>Claude API</th><th /></tr></thead>
              <tbody>{vs.map((v) => (
                <tr key={v.id}>
                  <td>{v.number}{v.id === s.currentVersionId && <> <span className="pill pill-green">In use</span></>}</td>
                  <td>{longDay(v.uploadedAt)} · {who(v.uploadedBy)}</td>
                  <td>{v.fileCount ? `${v.fileCount} · ${fmtBytes(v.bytes)}` : 'In the Console only'}</td>
                  <td>{v.anthropicVersion ? <span className="pill pill-green">Sent</span> : <><span className="pill pill-red">Not sent</span>{v.syncError && <div className="sm mt-1 max-w-md text-red">{v.syncError}</div>}</>}</td>
                  <td className="text-right">
                    {!v.anthropicVersion && v.fileCount > 0 && <form action={resendVersion.bind(null, v.id)}><Submit className="btn">Send again</Submit></form>}
                    {v.anthropicVersion && v.id !== s.currentVersionId && <form action={useVersion.bind(null, v.id)}><Submit className="btn" confirm={`Use version ${v.number} of ${s.name}?`}>Use this version</Submit></form>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>

            {list && (
              <details>
                <summary className="cursor-pointer text-[13px] font-semibold">Files in the version in use ({list.length})</summary>
                <ul className="sm mt-2 columns-2 gap-6">{list.map((f) => <li key={f.path}>{f.path} <span className="text-muted">· {fmtBytes(f.size)}</span></li>)}</ul>
              </details>
            )}
            {md && (
              <details>
                <summary className="cursor-pointer text-[13px] font-semibold">SKILL.md</summary>
                <pre className="mt-2 max-h-[480px] overflow-auto whitespace-pre-wrap rounded bg-panel-2 p-3 text-[12px] leading-relaxed">{md}</pre>
              </details>
            )}
          </section>
        )
      })}
    </>
  )
}
