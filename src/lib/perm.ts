// Who is signed in, and what they may see. Every page and action checks here on the server.
import 'server-only'
import { cache } from 'react'
import { redirect, notFound } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { users, clientMembers, clients } from '@/db/schema'
import { withFlash } from '@/lib/flash'
import { can, homeFor, type Ability, type PageKey } from '@/lib/access'

export { can, homeFor, hubLinks, itemRights, canMove, hubPage, itemPage, type PageKey, type Ability } from '@/lib/access'

// everything about a person except their password hash, which never leaves the database layer
export const userColumns = {
  id: users.id, name: users.name, email: users.email, username: users.username, mustChangePassword: users.mustChangePassword,
  passwordChangedAt: users.passwordChangedAt, sessionVersion: users.sessionVersion, failedLogins: users.failedLogins, lockedUntil: users.lockedUntil,
  lastLoginAt: users.lastLoginAt, deactivatedAt: users.deactivatedAt, agencyRole: users.agencyRole, pageAccess: users.pageAccess,
  marketingReviewer: users.marketingReviewer, createdAt: users.createdAt, updatedAt: users.updatedAt,
}
export type User = Omit<typeof users.$inferSelect, 'passwordHash'>
export type Me = User & { memberships: { clientId: string; role: 'approver' | 'viewer'; slug: string; name: string }[] }

// null when nobody is signed in, the login was deactivated, or their sessions were ended (session version raised)
export const getMe = cache(async (): Promise<Me | null> => {
  const session = await auth()
  if (!session?.user?.id) return null
  return meById(session.user.id, session.sv)
})

// a login that is still on, if its sessions are still the current ones (the connector checks its tokens the same way)
export async function meById(id: string, sessionVersion: number | undefined): Promise<Me | null> {
  const [me] = await db.select(userColumns).from(users).where(eq(users.id, id)).limit(1)
  if (!me || me.deactivatedAt || sessionVersion !== me.sessionVersion) return null
  const memberships = await db.select({ clientId: clientMembers.clientId, role: clientMembers.role, slug: clients.slug, name: clients.name })
    .from(clientMembers).innerJoin(clients, eq(clients.id, clientMembers.clientId)).where(and(eq(clientMembers.userId, me.id), eq(clients.active, true)))
  return { ...me, memberships }
}

// signed in; someone whose password was set by a super admin must choose their own first (the Your account page)
export async function requireUser({ allowPasswordChange = false } = {}) {
  const me = await getMe()
  if (!me) redirect('/login')
  if (me.mustChangePassword && !allowPasswordChange) redirect('/account')
  return me
}
// the Whissel team (both hubs and the Agency Hub). Which pages each of them may open is page access, below.
export async function requireAgency() {
  const me = await requireUser()
  if (!me.agencyRole) redirect('/portal')
  return me
}
// a page this person may open (Agency Hub → Users → Page access); anyone else goes to their first page with a message.
// Every page checks this itself: a layout's check doesn't run again when someone moves between its pages.
export async function requirePage(page: PageKey, ability: Ability = 'view') {
  const me = await requireAgency()
  if (!can(me, page, ability)) redirect(withFlash(homeFor(me), 'err', 'You don’t have access to that page. A super admin can change that.'))
  return me
}
// an action this person may take. The buttons are hidden from people who can't use them, so this only stops a forged request.
export async function requireAccess(page: PageKey, ability: Ability = 'edit') {
  const me = await requireAgency()
  if (!can(me, page, ability)) throw new Error('You don’t have access to do that. A super admin can change it on the Page access page.')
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
export const isSuperAdmin = (me: Pick<User, 'agencyRole'> | null) => me?.agencyRole === 'super_admin'

// a client account the signed-in person may open: any client for the team, only their own for client logins
export async function requireClientAccess(slug: string) {
  const me = await requireUser()
  const client = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!client) notFound()
  if (!me.agencyRole && !me.memberships.some((m) => m.clientId === client.id)) notFound()
  return { me, client }
}
