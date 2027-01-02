'use server'
// Automations → "Run Claude now": fires the agency's Claude Code routine (src/lib/routine.ts) to work through the writing
// queue with the connector, for one client or all of them, up to a number of keywords. Content calendar: Sign off, like
// approving keywords and Retry. Each press is saved in routine_runs (who, when, what was sent, the session link or the
// error). At most one start a minute and 25 an hour, under Anthropic's 30 an hour per routine.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, count, desc, eq, gte } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { clients, routineRuns } from '@/db/schema'
import * as Sentry from '@sentry/nextjs'
import { requireAccess } from '@/lib/perm'
import { personName, typesFor } from '@/lib/seo'
import { withFlash } from '@/lib/flash'
import { RoutineError, fireRoutine, routineConfigured } from '@/lib/routine'

const HERE = '/seo/automations'
const go = (key: 'ok' | 'err', msg: string): never => { revalidatePath(HERE); redirect(withFlash(HERE, key, msg)) }

export async function runClaude(fd: FormData) {
  const me = await requireAccess('calendar', 'signoff')
  if (!routineConfigured()) go('err', 'The Claude routine isn’t set up on this server yet.')
  const max = Math.min(20, Math.max(1, Number.parseInt(String(fd.get('max') ?? '5'), 10) || 5))
  const pick = String(fd.get('client') ?? '')
  let client: { id: string; name: string; slug: string } | null = null
  if (pick) {
    if (!z.uuid().safeParse(pick).success) go('err', 'Pick a client.')
    const c = await db.query.clients.findFirst({ where: eq(clients.id, pick), columns: { id: true, name: true, slug: true, active: true, contentTypes: true, privateTo: true } })
    if (!c || (c.privateTo && c.privateTo !== me.id)) go('err', 'That client wasn’t found.')
    if (!c!.active) go('err', `${c!.name} is paused or lost, so Claude doesn’t write for them.`)
    if (!typesFor(c!, 'seo').length) go('err', 'That client has no SEO deliverables.')
    client = { id: c!.id, name: c!.name, slug: c!.slug }
  }

  // not twice in a row, and well under Anthropic's hourly limit
  const [last] = await db.select({ at: routineRuns.createdAt }).from(routineRuns).orderBy(desc(routineRuns.createdAt)).limit(1)
  if (last && Date.now() - last.at.getTime() < 60_000) go('err', 'Claude was started less than a minute ago. Give it a moment.')
  const [hour] = await db.select({ n: count() }).from(routineRuns).where(and(gte(routineRuns.createdAt, new Date(Date.now() - 3600_000))))
  if ((hour?.n ?? 0) >= 25) go('err', 'Claude has been started 25 times this hour. Try again later.')

  // what the routine reads (as data, not instructions): the queue to work from and how much of it
  const sent = [
    `Whissel Hub writing run, started by ${personName(me) || 'the team'}.`,
    client ? `Client: ${client.name} (slug: ${client.slug}). Only this client's keywords.` : 'Client: every client, oldest first.',
    `Write at most ${max} ${max === 1 ? 'keyword' : 'keywords'} from list_queue, then stop.`,
  ].join('\n')
  const [row] = await db.insert(routineRuns).values({ byUser: me.id, clientId: client?.id ?? null, max, sent }).returning({ id: routineRuns.id })
  try {
    const { url } = await fireRoutine(sent)
    await db.update(routineRuns).set({ sessionUrl: url }).where(eq(routineRuns.id, row.id))
  } catch (e) {
    const msg = e instanceof RoutineError ? e.message : 'The routine didn’t start: something went wrong on our side.'
    await db.update(routineRuns).set({ error: msg }).where(eq(routineRuns.id, row.id))
    if (!(e instanceof RoutineError)) { console.error('[routine] firing failed', e); Sentry.captureException(e) }
    go('err', msg)
  }
  go('ok', `Claude is on it: up to ${max} ${max === 1 ? 'keyword' : 'keywords'}${client ? ` for ${client.name}` : ''}. Drafts show up here as they’re saved.`)
}
