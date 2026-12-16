// Rules for people's logins, shared by the Users pages (super admins) and Portal access (admins).
import 'server-only'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'

export type Role = 'super_admin' | 'admin' | 'team' | 'client'
export const ROLES: { key: Role; label: string; hint: string }[] = [
  { key: 'super_admin', label: 'Super admin', hint: 'Everything, plus people: makes logins, sets roles and resets passwords.' },
  { key: 'admin', label: 'Admin', hint: 'The whole team’s view, plus adding clients, client settings and portal access.' },
  { key: 'team', label: 'Team', hint: 'Both hubs and the Agency Hub: deliverables, QA, analytics, leads.' },
  { key: 'client', label: 'Client login', hint: 'Only the client portal, for the accounts it’s given access to.' },
]
export const roleOf = (u: { agencyRole: string | null }): Role => (u.agencyRole as Role | null) ?? 'client'
export const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label])) as Record<Role, string>

export { cleanUsername, cleanEmail, usernameProblem, emailProblem } from './loginRules'

// another login already uses this username or email (whatever the capitals)
export async function usernameTaken(username: string, exceptId?: string) {
  const [r] = await db.select({ id: users.id }).from(users)
    .where(and(eq(sql`lower(${users.username})`, username.toLowerCase()), exceptId ? ne(users.id, exceptId) : undefined)).limit(1)
  return !!r
}
export async function emailTaken(email: string, exceptId?: string) {
  const [r] = await db.select({ id: users.id }).from(users)
    .where(and(eq(sql`lower(${users.email})`, email.toLowerCase()), exceptId ? ne(users.id, exceptId) : undefined)).limit(1)
  return !!r
}

// a free username made from an email address: jane.doe@x.com → jane.doe, then jane.doe2, jane.doe3…
export async function usernameFromEmail(email: string) {
  let base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+/, '').slice(0, 36)
  if (base.length < 3) base = `${base}user`.slice(0, 36)
  for (let n = 1; n < 500; n++) {
    const u = n === 1 ? base : `${base}${n}`
    if (!(await usernameTaken(u))) return u
  }
  return `${base}-${crypto.randomUUID().slice(0, 6)}`
}

// super admins who can still sign in, other than `exceptId`; there must always be at least one
export async function otherActiveSuperAdmins(exceptId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(users)
    .where(and(eq(users.agencyRole, 'super_admin'), isNull(users.deactivatedAt), ne(users.id, exceptId)))
  return r?.n ?? 0
}
