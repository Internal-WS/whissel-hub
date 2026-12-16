// Who is signed in, and what they may see. Every page and action checks here on the server.
import 'server-only'
import { cache } from 'react'
import { redirect, notFound } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { users, clientMembers, clients } from '@/db/schema'

// everything about a person except their password hash, which never leaves the database layer
export const userColumns = {
  id: users.id, name: users.name, email: users.email, username: users.username, mustChangePassword: users.mustChangePassword,
  passwordChangedAt: users.passwordChangedAt, sessionVersion: users.sessionVersion, failedLogins: users.failedLogins, lockedUntil: users.lockedUntil,
  lastLoginAt: users.lastLoginAt, deactivatedAt: users.deactivatedAt, agencyRole: users.agencyRole, firstReviewer: users.firstReviewer,
  finalReviewer: users.finalReviewer, marketingReviewer: users.marketingReviewer, createdAt: users.createdAt, updatedAt: users.updatedAt,
}
export type User = Omit<typeof users.$inferSelect, 'passwordHash'>
export type Me = User & { memberships: { clientId: string; role: 'approver' | 'viewer'; slug: string; name: string }[] }

// null when nobody is signed in, the login was deactivated, or their sessions were ended (session version raised)
export const getMe = cache(async (): Promise<Me | null> => {
  const session = await auth()
  if (!session?.user?.id) return null
  const [me] = await db.select(userColumns).from(users).where(eq(users.id, session.user.id)).limit(1)
  if (!me || me.deactivatedAt || session.sv !== me.sessionVersion) return null
  const memberships = await db.select({ clientId: clientMembers.clientId, role: clientMembers.role, slug: clients.slug, name: clients.name })
    .from(clientMembers).innerJoin(clients, eq(clients.id, clientMembers.clientId)).where(and(eq(clientMembers.userId, me.id), eq(clients.active, true)))
  return { ...me, memberships }
})

// signed in; someone whose password was set by a super admin must choose their own first (the Your account page)
export async function requireUser({ allowPasswordChange = false } = {}) {
  const me = await getMe()
  if (!me) redirect('/login')
  if (me.mustChangePassword && !allowPasswordChange) redirect('/account')
  return me
}
// the Whissel team (both hubs and the Agency Hub)
export async function requireAgency() {
  const me = await requireUser()
  if (!me.agencyRole) redirect('/portal')
  return me
}
// clients, client settings and portal access
export async function requireAdmin() {
  const me = await requireAgency()
  if (!isAdmin(me)) throw new Error('Only an admin can do this.')
  return me
}
// people, roles and passwords
export async function requireSuperAdmin() {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) throw new Error('Only a super admin can do this.')
  return me
}
// pages only super admins may open (the task board): anyone else gets "not found"
export async function requireSuperAdminPage() {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) notFound()
  return me
}
export const isAdmin = (me: Pick<User, 'agencyRole'> | null) => me?.agencyRole === 'admin' || me?.agencyRole === 'super_admin'
export const isSuperAdmin = (me: Pick<User, 'agencyRole'> | null) => me?.agencyRole === 'super_admin'

// a client account the signed-in person may open: any client for the team, only their own for client logins
export async function requireClientAccess(slug: string) {
  const me = await requireUser()
  const client = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!client) notFound()
  if (!me.agencyRole && !me.memberships.some((m) => m.clientId === client.id)) notFound()
  return { me, client }
}
