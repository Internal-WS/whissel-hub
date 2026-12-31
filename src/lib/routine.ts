import 'server-only'
// Firing the agency's Claude Code routine (a cloud task on the agency's Claude account that works through the hub's writing
// queue with the Whissel Hub connector; setup in docs/claude-routine.md). Anthropic's routine API trigger:
//   POST https://api.anthropic.com/v1/claude_code/routines/{CLAUDE_ROUTINE_ID}/fire   { text }
// The routine's own token (CLAUDE_ROUTINE_TOKEN) lives only in .env. It is never stored, logged, shown or put in an error,
// and only this file reads it. Runs use the Claude subscription of the account that owns the routine, not the API.
// The endpoint is experimental (research preview), so a failure comes back as a plain message, never a crash.

const API = 'https://api.anthropic.com/v1/claude_code/routines'
const VERSION = '2026-10-21'

export class RoutineError extends Error {}

const id = () => (process.env.CLAUDE_ROUTINE_ID ?? '').trim()
const token = () => (process.env.CLAUDE_ROUTINE_TOKEN ?? '').trim()

// set up on this server: an id shaped like Anthropic's (trig_…) and a token
export const routineConfigured = () => /^trig_[\w-]{4,200}$/.test(id()) && token().length > 20

// fires the routine with the text it should work from; returns the new session's link
export async function fireRoutine(text: string): Promise<{ sessionId: string | null; url: string | null }> {
  if (!routineConfigured()) throw new RoutineError('The Claude routine isn’t set up on this server yet.')
  let res: Response
  try {
    res = await fetch(`${API}/${encodeURIComponent(id())}/fire`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token()}`, 'anthropic-version': VERSION, 'content-type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 60000) }),
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    })
  } catch {
    throw new RoutineError('Couldn’t reach Anthropic to start the routine. Try again in a minute.')
  }
  if (!res.ok) {
    // only the status and Anthropic's error type go back: never the request, its headers or the token
    let type = ''
    try { const j = (await res.json()) as { error?: { type?: unknown } }; type = typeof j?.error?.type === 'string' ? j.error.type.slice(0, 60) : '' } catch {}
    const why = res.status === 401 || res.status === 403 ? 'the routine’s token was refused (generate a new one and update CLAUDE_ROUTINE_TOKEN)'
      : res.status === 404 ? 'Anthropic doesn’t know that routine (check CLAUDE_ROUTINE_ID)'
      : res.status === 429 ? 'it has been started too often this hour (Anthropic allows 30 an hour per routine)'
      : `Anthropic answered ${res.status}${type ? ` (${type})` : ''}`
    throw new RoutineError(`The routine didn’t start: ${why}.`)
  }
  const j = (await res.json().catch(() => ({}))) as { claude_code_session_id?: unknown; claude_code_session_url?: unknown }
  const url = typeof j.claude_code_session_url === 'string' && /^https:\/\/claude\.ai\//.test(j.claude_code_session_url) ? j.claude_code_session_url.slice(0, 500) : null
  const sessionId = typeof j.claude_code_session_id === 'string' ? j.claude_code_session_id.slice(0, 200) : null
  return { sessionId, url }
}
