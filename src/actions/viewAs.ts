'use server'
// Super admins only: view the hub as another login (view-only; see src/lib/viewAs.ts). Switching is logged in audit_log.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { signedInMe, homeFor, meById } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { audit } from '@/lib/audit'
import { clearViewAs, setViewAs, viewAsTarget } from '@/lib/viewAs'

export async function startViewAs(fd: FormData) {
  const me = await signedInMe()
  if (!me) redirect('/login')
  if (me.agencyRole !== 'super_admin') redirect(withFlash(homeFor(me), 'err', 'Only super admins can view as someone else.'))
  const id = String(fd.get('user') ?? '')
  if (!id || id === me.id) { await stopViewAs(); return }
  const [row] = /^[\w-]{1,64}$/.test(id) ? await db.select({ sv: users.sessionVersion }).from(users).where(eq(users.id, id)).limit(1) : []
  const target = row ? await meById(id, row.sv) : null
  if (!target) redirect(withFlash(homeFor(me), 'err', 'That login isn’t available (it may be turned off).'))
  await setViewAs(target.id, me.id)
  await audit(me, 'view_as.start', target)
  revalidatePath('/', 'layout')
  redirect(withFlash(target.agencyRole ? homeFor(target) : target.memberships[0] ? `/portal/${target.memberships[0].slug}` : '/portal', 'ok', `Viewing as ${target.name || target.username}. Changes are off until you switch back.`))
}

export async function stopViewAs() {
  const me = await signedInMe()
  if (!me) redirect('/login')
  const was = me.agencyRole === 'super_admin' ? await viewAsTarget(me.id) : null
  await clearViewAs()
  const [t] = was ? await db.select({ id: users.id, username: users.username, name: users.name }).from(users).where(eq(users.id, was)).limit(1) : []
  if (t) await audit(me, 'view_as.stop', t)
  revalidatePath('/', 'layout')
  redirect(withFlash(homeFor(me), 'ok', 'Back to your own login'))
}
