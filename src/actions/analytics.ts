'use server'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { requireAccess } from '@/lib/perm'
import { withFlash } from '@/lib/flash'

const run = promisify(execFile)

// "Pull now": runs the nightly Search Console and GA4 pull for one client and waits for it (usually under a minute)
export async function pullAnalytics(clientId: string, back: string) {
  await requireAccess('analytics')
  const to = back.startsWith('/seo') ? back : '/seo'
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { slug: true, name: true } })
  if (!c) redirect(withFlash(to, 'err', 'That client no longer exists.'))
  try {
    // tsx runs the job file directly; no shell, and the slug comes from the database
    await run(process.execPath, [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), 'src/jobs/nightly.ts', `--client=${c.slug}`, '--only=gsc,ga4'], { cwd: process.cwd(), timeout: 180_000 })
  } catch {
    // the job saves its own error on the client; show that
    const after = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { analyticsError: true } })
    redirect(withFlash(to, 'err', `${c.name}: ${after?.analyticsError || 'the pull didn’t finish. Try again in a minute.'}`))
  }
  redirect(withFlash(to, 'ok', `${c.name}: numbers pulled`))
}
