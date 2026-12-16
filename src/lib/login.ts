// Checking a username (or email) and password. Used only by the sign-in provider in src/auth.ts.
// - a wrong username takes as long as a wrong password, and gets the same answer
// - 10 wrong passwords in a row lock that login for 15 minutes (a super admin can unlock it sooner)
// - each address (IP) gets 30 tries per 15 minutes, counted in memory (the hub runs as one process)
// - a deactivated login is told so only after the right password
import 'server-only'
import { eq, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { dummyCheck, hashPassword, needsRehash, verifyPassword } from './password'
import { MAX_PASSWORD } from './loginRules'
import { audit } from './audit'

export type LoginFail = 'invalid' | 'locked' | 'rate' | 'disabled' | 'missing'
export type LoginOk = { id: string; name: string | null; email: string; sessionVersion: number }

const MAX_FAILS = 10, LOCK_MINUTES = 15
const IP_TRIES = 30, WINDOW_MS = 15 * 60_000

// tries per address, and wrong passwords for usernames that don't exist (so those lock like real ones and give nothing away)
const byIp = new Map<string, { n: number; until: number }>()
const ghosts = new Map<string, { n: number; until: number }>()
const prune = (map: Map<string, { n: number; until: number }>, now: number) => {
  if (map.size > 20_000) for (const [k, v] of map) if (v.until < now) map.delete(k)
  if (map.size > 20_000) map.clear()
}
function ipTry(ip: string, now: number) {
  prune(byIp, now)
  const e = byIp.get(ip)
  if (!e || e.until < now) { byIp.set(ip, { n: 1, until: now + WINDOW_MS }); return 1 }
  return ++e.n
}
// a wrong password for a username that doesn't exist; true when that "login" is now locked
function ghostFail(id: string, now: number) {
  prune(ghosts, now)
  const g = ghosts.get(id)
  if (!g || g.until < now) { ghosts.set(id, { n: 1, until: now + 24 * 3600_000 }); return false }
  if (++g.n < MAX_FAILS) return false
  g.until = now + LOCK_MINUTES * 60_000
  return true
}

export async function attemptLogin(identifier: string, password: string, ip: string): Promise<{ ok: true; user: LoginOk } | { ok: false; why: LoginFail }> {
  const id = identifier.trim().toLowerCase().slice(0, 254)
  if (!id || !password) return { ok: false, why: 'missing' }
  if (password.length > MAX_PASSWORD * 4) return { ok: false, why: 'invalid' }
  const now = Date.now()
  if (ipTry(ip, now) > IP_TRIES) return { ok: false, why: 'rate' }

  const rows = await db.select({ id: users.id, name: users.name, email: users.email, username: users.username, passwordHash: users.passwordHash,
    sessionVersion: users.sessionVersion, lockedUntil: users.lockedUntil, deactivatedAt: users.deactivatedAt })
    .from(users).where(or(eq(sql`lower(${users.username})`, id), eq(sql`lower(${users.email})`, id))).limit(3)
  // a username match wins; an email shared by two logins (different capitals) matches neither
  const u = rows.find((r) => r.username.toLowerCase() === id) ?? (rows.length === 1 ? rows[0] : undefined)

  if (!u || !u.passwordHash) {
    const g = ghosts.get(id)
    if (g && g.n >= MAX_FAILS && g.until > now) return { ok: false, why: 'locked' }
    await dummyCheck(password)
    return { ok: false, why: ghostFail(id, now) ? 'locked' : 'invalid' }
  }
  if (u.lockedUntil && u.lockedUntil.getTime() > now) return { ok: false, why: 'locked' }

  if (!(await verifyPassword(password, u.passwordHash))) {
    // one statement, so two tries at once can't both slip past the count. An expired lock starts the count again.
    const [r] = await db.update(users).set({
      failedLogins: sql`case when ${users.lockedUntil} is not null and ${users.lockedUntil} <= now() then 1 else ${users.failedLogins} + 1 end`,
      lockedUntil: sql`case when ${users.lockedUntil} is not null and ${users.lockedUntil} <= now() then null
        when ${users.failedLogins} + 1 >= ${MAX_FAILS} then now() + make_interval(mins => ${LOCK_MINUTES}) else ${users.lockedUntil} end`,
    }).where(eq(users.id, u.id)).returning({ failedLogins: users.failedLogins, lockedUntil: users.lockedUntil })
    if (r?.lockedUntil && r.lockedUntil.getTime() > now) {
      if (r.failedLogins === MAX_FAILS) await audit(null, 'user.locked', u, { minutes: LOCK_MINUTES })
      return { ok: false, why: 'locked' }
    }
    return { ok: false, why: 'invalid' }
  }

  if (u.deactivatedAt) return { ok: false, why: 'disabled' }
  const rehash = needsRehash(u.passwordHash) ? await hashPassword(password) : null
  await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(), ...(rehash ? { passwordHash: rehash } : {}) }).where(eq(users.id, u.id))
  return { ok: true, user: { id: u.id, name: u.name, email: u.email, sessionVersion: u.sessionVersion } }
}

// the address a request came from. Behind Caddy the last X-Forwarded-For entry is the one Caddy added (the real visitor).
export function requestIp(headers: Headers) {
  const fwd = headers.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean)
  return (fwd?.length ? fwd[fwd.length - 1] : headers.get('x-real-ip')) || 'unknown'
}
