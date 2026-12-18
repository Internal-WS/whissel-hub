'use server'
import { eq, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { AuthError } from 'next-auth'
import { db } from '@/db'
import { users } from '@/db/schema'
import { signIn } from '@/auth'
import { requireUser, homeFor } from '@/lib/perm'
import { attemptLogin, requestIp } from '@/lib/login'
import { hashPassword, verifyPassword } from '@/lib/password'
import { passwordProblem } from '@/lib/loginRules'
import { audit } from '@/lib/audit'
import { withFlash } from '@/lib/flash'
import { endConnection, liveConnections } from '@/lib/oauth'
import { redirect } from 'next/navigation'

export type PasswordState = { error?: string }

export async function changePassword(_prev: PasswordState, fd: FormData): Promise<PasswordState> {
  const me = await requireUser({ allowPasswordChange: true })
  const current = String(fd.get('current') ?? ''), next = String(fd.get('next') ?? ''), again = String(fd.get('again') ?? '')
  if (next !== again) return { error: 'The two new passwords don’t match.' }
  const bad = passwordProblem(next, me)
  if (bad) return { error: bad }
  // the current password is checked like a sign-in, so it counts toward the same lockout and throttling
  const check = await attemptLogin(me.username, current, requestIp(await headers()))
  if (!check.ok) return { error: check.why === 'locked' || check.why === 'rate' ? 'Too many wrong tries. Wait 15 minutes and try again.' : 'Your current password isn’t right.' }
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, me.id))
  if (await verifyPassword(next, row?.hash)) return { error: 'Pick a new password, not the one you have now.' }
  await db.update(users).set({
    passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date(),
    sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date(),
  }).where(eq(users.id, me.id))
  await audit(me, 'user.password_change', me)
  // every other session ended above; sign this browser back in with the new password
  try {
    await signIn('credentials', { username: me.username, password: next, redirectTo: withFlash(me.agencyRole ? homeFor(me) : '/portal', 'ok', 'Password changed. You were signed out on your other devices.') })
  } catch (e) {
    if (e instanceof AuthError) return { error: 'Your password was changed, but you were signed out. Sign in again with the new one.' }
    throw e
  }
  return {}
}

// ending one of your own connections from Claude or Grok (src/lib/oauth.ts)
export async function disconnectApp(id: string) {
  const me = await requireUser({ allowPasswordChange: true })
  const c = (await liveConnections(me)).find((x) => x.id === id)
  if (!c) redirect(withFlash('/account', 'err', 'That connection has already ended.'))
  await endConnection(c.id, me.id, 'Disconnected on Your account')
  await audit(me, 'app.disconnect', me, { app: c.app })
  redirect(withFlash('/account', 'ok', `${c.app} disconnected. It can’t use the hub until you connect it again.`))
}

