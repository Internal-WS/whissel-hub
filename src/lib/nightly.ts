// The nightly data pull, started by the hub itself (NIGHTLY=on) instead of a server timer: on Dokploy the Docker image only
// runs the hub, so nothing else would start it. Every few minutes it checks whether it's past NIGHTLY_AT (Toronto time,
// default 04:30) and tonight's pull hasn't started; then it claims the night in job_runs (one row per night, so two copies
// of the hub during a redeploy never both run it, and a restart doesn't run it again) and starts src/jobs/nightly.ts as
// its own process, the way the Sync button does (src/lib/syncRuns.ts). A night the hub was down is caught up when it's
// back. Everything the job does is the same as `pnpm jobs:nightly`; DataForSEO isn't part of it (that's jobs:ai).
import 'server-only'
import { spawn } from 'node:child_process'
import path from 'node:path'
import * as Sentry from '@sentry/nextjs'
import { and, desc, eq, isNull, lt } from 'drizzle-orm'
import { db } from '@/db'
import { jobRuns } from '@/db/schema'
import { torontoDay } from './seo'

const JOB = 'nightly'
const EVERY_MS = 5 * 60_000
const MAX_MS = 3 * 3_600_000 // a run still going after this is stopped

export const nightlyOn = () => process.env.NIGHTLY === 'on'
// minutes after midnight, Toronto time
export function nightlyAt() {
  const m = /^(\d{1,2}):(\d{2})$/.exec(process.env.NIGHTLY_AT?.trim() ?? '')
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : 4 * 60 + 30
}
const torontoMinutes = (d = new Date()) => {
  const [h, m] = d.toLocaleTimeString('en-GB', { timeZone: 'America/Toronto', hour12: false, hour: '2-digit', minute: '2-digit' }).split(':').map(Number)
  return (h % 24) * 60 + m
}
const lastLines = (out: string) => out.trim().split('\n').filter((l) => l.trim()).slice(-3).join('\n').slice(-1000) || null

export async function lastNightly() {
  const [r] = await db.select().from(jobRuns).where(eq(jobRuns.job, JOB)).orderBy(desc(jobRuns.startedAt)).limit(1)
  return r ?? null
}

async function tick() {
  // a run that never finished (the hub stopped while it ran) is closed as failed
  await db.update(jobRuns).set({ finishedAt: new Date(), ok: false, note: 'Stopped part way: the hub restarted or it ran too long.' })
    .where(and(eq(jobRuns.job, JOB), isNull(jobRuns.finishedAt), lt(jobRuns.startedAt, new Date(Date.now() - MAX_MS - EVERY_MS))))
  if (torontoMinutes() < nightlyAt()) return
  const day = torontoDay()
  const [claim] = await db.insert(jobRuns).values({ job: JOB, day }).onConflictDoNothing().returning({ id: jobRuns.id })
  if (!claim) return // tonight's already started, here or in another copy of the hub
  console.log(`[nightly] starting the data pull for ${day}`)
  const root = process.cwd()
  const child = spawn(path.join(root, 'node_modules/.bin/tsx'), ['src/jobs/nightly.ts'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: process.env })
  let out = '', done = false
  const keep = (b: Buffer) => { out = (out + b.toString()).slice(-8000) }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const timer = setTimeout(() => child.kill(), MAX_MS)
  const finish = async (ok: boolean, note: string | null) => {
    if (done) return
    done = true
    clearTimeout(timer)
    console.log(`[nightly] ${ok ? 'done' : 'finished with errors'}${note ? `: ${note.split('\n').at(-1)}` : ''}`)
    try { await db.update(jobRuns).set({ finishedAt: new Date(), ok, note }).where(eq(jobRuns.id, claim.id)) } catch (e) { console.error('[nightly] could not save the result', e) }
  }
  child.on('exit', (code) => void finish(code === 0, lastLines(out)))
  child.on('error', (e) => void finish(false, `Couldn’t start the job: ${e.message}`))
}

export function startNightly() {
  const g = globalThis as unknown as { nightly?: boolean }
  if (g.nightly) return
  g.nightly = true
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try { await tick() } catch (e) { console.error('[nightly] the check failed', e); Sentry.captureException(e) } finally { busy = false }
  }
  const at = nightlyAt()
  console.log(`[nightly] on: the data pull runs each night after ${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')} Toronto time`)
  setTimeout(run, 60_000)
  setInterval(run, EVERY_MS)
}
