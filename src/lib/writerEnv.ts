// The Claude API writer's settings from .env, read forgivingly: spaces and quotes around a value are ignored,
// AI_WRITER takes on/true/yes/1 in any case, and the skill id is also found under the names people mistype.
// Plain module (no server-only): src/instrumentation.ts reads it before anything else loads.

const clean = (v: string | undefined) => (v ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim()
const first = (...names: string[]) => names.map((n) => clean(process.env[n])).find(Boolean) ?? ''

export const apiKey = () => first('ANTHROPIC_API_KEY')
// an organization-wide key (not made inside a workspace) must name the workspace on every request
export const workspaceId = () => first('ANTHROPIC_WORKSPACE_ID')
export const anthropicOptions = () => ({
  apiKey: apiKey(),
  ...(workspaceId() ? { defaultHeaders: { 'anthropic-workspace-id': workspaceId() } } : {}),
})
export const writingSkill = () => first('AI_SKILL_WRITING', 'AI_SKILL_WRITER', 'AI_WRITING_SKILL', 'AI_SKILL_ID')
export const writerOn = () => ['on', 'true', 'yes', '1'].includes(first('AI_WRITER').toLowerCase())

// what's missing (empty when the writer can run). hubSkill: a writing skill is chosen in Agency Hub → Claude skills,
// so AI_SKILL_WRITING isn't needed.
export function writerMissing(hubSkill = false): string[] {
  const out: string[] = []
  if (!apiKey()) out.push('ANTHROPIC_API_KEY')
  else if (!apiKey().startsWith('sk-ant-')) out.push('ANTHROPIC_API_KEY (it should start with sk-ant-)')
  if (!hubSkill) {
    if (!writingSkill()) out.push('a writing skill (Agency Hub → Claude skills)')
    else if (!writingSkill().startsWith('skill_')) out.push('AI_SKILL_WRITING (it should start with skill_)')
  }
  if (!writerOn()) out.push('AI_WRITER=on')
  return out
}
