// Who is signed in, and what they may see. Every page and action checks here on the server.
import 'server-only'
import { cache } from 'react'
import { redirect, notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { and, eq } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { users, clientMembers, clients } from '@/db/schema'
import { withFlash } from '@/lib/flash'
import { viewAsTarget } from '@/lib/viewAs'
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
// viewAs: set while a super admin is viewing the hub as this person (src/lib/viewAs.ts); `by` is the super admin
export type Me = User & { memberships: { clientId: string; role: 'approver' | 'viewer'; slug: string; name: string }[]; viewAs?: { by: { id: string; name: string } } }

// null when nobody is signed in, the login was deactivated, or their sessions were ended (session version raised)
export const getMe = cache(async (): Promise<Me | null> => {
  const session = await auth()
  if (!session?.user?.id) return null
  const me = await meById(session.user.id, session.sv)
  if (me?.agencyRole !== 'super_admin') return me
  // a super admin viewing the hub as someone else (view-only: any change is refused here, before an action runs)
  const targetId = await viewAsTarget(me.id)
  if (!targetId || targetId === me.id) return me
  const target = await activeById(targetId)
  if (!target) return me
  const h = await headers()
  if (h.get('next-action')) {
    const back = (() => { try { const u = new URL(h.get('referer') ?? ''); return u.pathname + u.search } catch { return '/' } })()
    redirect(withFlash(back, 'err', `You’re viewing as ${target.name || target.username}, so changes are off. Switch back to save.`))
  }
  return { ...target, mustChangePassword: false, viewAs: { by: { id: me.id, name: me.name || me.username } } }
})

// the person actually signed in, ignoring "view as" (only for switching it on and off)
export async function signedInMe(): Promise<Me | null> {
  const session = await auth()
  return session?.user?.id ? meById(session.user.id, session.sv) : null
}

// a login that's still on, whatever its sessions (for viewing as someone)
async function activeById(id: string): Promise<Me | null> {
  const [u] = await db.select({ sessionVersion: users.sessionVersion }).from(users).where(eq(users.id, id)).limit(1)
  return u ? meById(id, u.sessionVersion) : null
}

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
// the Agency Hub (clients, analytics, onboarding, workflows, skills, users) is super admins only: anyone else is sent
// to their own first page. Every Agency page calls this itself, since layouts don't re-run on navigation
export async function requireAgencyHub() {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) redirect(withFlash(homeFor(me), 'err', 'The Agency Hub is for super admins.'))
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
  // a test client kept private to someone else (client logins on it still see their portal)
  if (me.agencyRole && client.privateTo && client.privateTo !== me.id) notFound()
  return { me, client }
}
