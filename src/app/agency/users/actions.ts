'use server'
// People and their logins. Super admins only: every action checks that first, then logs what it did (src/lib/audit.ts).
// Passwords are never put in an address, a message or the log.
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { users, clientMembers, clients } from '@/db/schema'
import { requireSuperAdmin, userColumns, type User } from '@/lib/perm'
import { PRESETS, PAGES, presetAccess, cleanAccess, accessChanges } from '@/lib/access'
import { withFlash } from '@/lib/flash'
import { audit } from '@/lib/audit'
import { endConnection, liveConnections } from '@/lib/oauth'
import { hashPassword } from '@/lib/password'
import { passwordProblem } from '@/lib/loginRules'
import {
  ROLES, ROLE_LABEL, roleOf, cleanUsername, cleanEmail, usernameProblem, emailProblem, usernameTaken, emailTaken, usernameFromEmail,
  otherActiveSuperAdmins, type Role,
} from '@/lib/accounts'

const page = (id: string) => `/agency/users/${id}`
const done = (path: string, msg: string): never => { revalidatePath('/agency/users', 'layout'); redirect(withFlash(path, 'ok', msg)) }
const fail = (path: string, msg: string): never => redirect(withFlash(path, 'err', msg))
const isUuid = (v: string) => z.uuid().safeParse(v).success

async function target(id: string): Promise<User> {
  const [u] = await db.select(userColumns).from(users).where(eq(users.id, id)).limit(1)
  if (!u) fail('/agency/users', 'That person was not found.')
  return u!
}
const readRole = (v: unknown): Role => (ROLES.some((r) => r.key === v) ? (v as Role) : 'team')
// the marketing QA step (Diego). SEO checks have their owners on Workflows.
const reviewerFlags = (fd: FormData, role: Role) => ({ marketingReviewer: role !== 'client' && fd.get('marketingReviewer') === 'on' })

export async function createUser(fd: FormData) {
  const me = await requireSuperAdmin()
  const back = '/agency/users/new'
  const name = String(fd.get('name') ?? '').trim().slice(0, 120) || null
  const email = cleanEmail(fd.get('email'))
  const role = readRole(fd.get('role'))
  const password = String(fd.get('password') ?? '')
  const emailBad = emailProblem(email)
  if (emailBad) fail(back, emailBad)
  if (await emailTaken(email)) fail(back, 'Someone already has a login with that email.')
  const username = cleanUsername(fd.get('username')) || await usernameFromEmail(email)
  const userBad = usernameProblem(username)
  if (userBad) fail(back, userBad)
  if (await usernameTaken(username)) fail(back, 'That username is taken. Pick another.')
  const pwBad = passwordProblem(password, { username, email, name })
  if (pwBad) fail(back, pwBad)
  const clientId = String(fd.get('clientId') ?? '')
  if (role === 'client' && clientId && !isUuid(clientId)) fail(back, 'Pick a client.')

  const [u] = await db.insert(users).values({
    name, email, username, agencyRole: role === 'client' ? null : role, ...reviewerFlags(fd, role),
    pageAccess: role === 'team' ? presetAccess(fd.get('preset')) : {},
    passwordHash: await hashPassword(password), mustChangePassword: fd.get('mustChange') === 'on', passwordChangedAt: new Date(),
  }).returning({ id: users.id, username: users.username, name: users.name })
  if (role === 'client' && clientId) {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { id: true, name: true } })
    if (c) {
      await db.insert(clientMembers).values({ clientId: c.id, userId: u.id, role: fd.get('access') === 'viewer' ? 'viewer' : 'approver' }).onConflictDoNothing()
      await audit(me, 'user.access_add', u, { client: c.name })
    }
  }
  await audit(me, 'user.create', u, { role: ROLE_LABEL[role], ...(role === 'team' ? { access: PRESETS.find((p) => p.key === fd.get('preset'))?.label ?? 'View only' } : {}) })
  done(page(u.id), `${username} can now sign in. Give them their password in person or by phone, not in the same email as the username.`)
}

export async function updateUser(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  const name = String(fd.get('name') ?? '').trim().slice(0, 120) || null
  const email = cleanEmail(fd.get('email')), username = cleanUsername(fd.get('username'))
  const bad = emailProblem(email) ?? usernameProblem(username)
  if (bad) fail(page(id), bad)
  if (await emailTaken(email, id)) fail(page(id), 'Someone else already has a login with that email.')
  if (await usernameTaken(username, id)) fail(page(id), 'That username is taken. Pick another.')
  await db.update(users).set({ name, email, username, updatedAt: new Date() }).where(eq(users.id, id))
  const changed = Object.entries({ name: [u.name, name], email: [u.email, email], username: [u.username, username] }).filter(([, [a, b]]) => a !== b).map(([k]) => k)
  if (changed.length) await audit(me, 'user.update', { id, username }, { changed })
  done(page(id), 'Details saved')
}

export async function setRole(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.id === me.id) fail(page(id), 'You can’t change your own role. Ask another super admin.')
  const role = readRole(fd.get('role')), was = roleOf(u)
  if (was === 'super_admin' && role !== 'super_admin' && u.deactivatedAt == null && (await otherActiveSuperAdmins(id)) === 0) fail(page(id), 'There must always be at least one super admin.')
  // someone joining the team with no page access yet starts with View only; a client login keeps none
  const access = role === 'client' ? { pageAccess: {} } : role === 'team' && !Object.keys(u.pageAccess ?? {}).length ? { pageAccess: presetAccess('view') } : {}
  await db.update(users).set({ agencyRole: role === 'client' ? null : role, ...reviewerFlags(fd, role), ...access, updatedAt: new Date() }).where(eq(users.id, id))
  // the team sees every client, so a team member keeps no portal memberships
  if (role !== 'client') await db.delete(clientMembers).where(eq(clientMembers.userId, id))
  const flags = reviewerFlags(fd, role)
  await audit(me, 'user.role', u, { from: ROLE_LABEL[was], to: ROLE_LABEL[role], qa: Object.entries(flags).filter(([, v]) => v).map(([k]) => k) })
  done(page(id), role === was ? 'QA steps saved' : `Now ${ROLE_LABEL[role].toLowerCase()}`)
}

export async function resetPassword(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.id === me.id) fail(page(id), 'Change your own password on Your account.')
  const password = String(fd.get('password') ?? ''), mustChange = fd.get('mustChange') === 'on'
  const bad = passwordProblem(password, u)
  if (bad) fail(page(id), bad)
  await db.update(users).set({
    passwordHash: await hashPassword(password), mustChangePassword: mustChange, passwordChangedAt: new Date(),
    sessionVersion: sql`${users.sessionVersion} + 1`, failedLogins: 0, lockedUntil: null, updatedAt: new Date(),
  }).where(eq(users.id, id))
  await audit(me, 'user.password_reset', u, { mustChange })
  done(page(id), `Password set${mustChange ? '. They’ll choose their own when they sign in' : ''}. They were signed out everywhere.`)
}

export async function unlockUser(id: string) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, id))
  await audit(me, 'user.unlock', u)
  done(page(id), 'Unlocked. They can try again now.')
}

export async function signOutEverywhere(id: string) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.id === me.id) fail(page(id), 'To sign yourself out, use Sign out.')
  await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id))
  await audit(me, 'user.signout_all', u)
  done(page(id), 'Signed out on every device')
}

// ending someone's connection from Claude or Grok (src/lib/oauth.ts)
export async function disconnectUserApp(id: string, connectionId: string) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  const c = (await liveConnections(u)).find((x) => x.id === connectionId)
  if (!c) fail(page(id), 'That connection has already ended.')
  await endConnection(c!.id, me.id, 'Disconnected by a super admin')
  await audit(me, 'app.disconnect', u, { app: c!.app })
  done(page(id), `${c!.app} disconnected`)
}

export async function setActive(id: string, active: boolean) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.id === me.id) fail(page(id), 'You can’t turn off your own login.')
  if (!active && u.agencyRole === 'super_admin' && (await otherActiveSuperAdmins(id)) === 0) fail(page(id), 'There must always be at least one super admin who can sign in.')
  await db.update(users).set(active
    ? { deactivatedAt: null, failedLogins: 0, lockedUntil: null, updatedAt: new Date() }
    : { deactivatedAt: new Date(), sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() }).where(eq(users.id, id))
  await audit(me, active ? 'user.reactivate' : 'user.deactivate', u)
  done(page(id), active ? 'Turned back on. They can sign in again.' : 'Turned off and signed out. Their work and history stay.')
}

export async function deleteUser(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.id === me.id) fail(page(id), 'You can’t delete your own login.')
  if (cleanUsername(fd.get('confirm')) !== u.username.toLowerCase()) fail(page(id), `Type ${u.username} to confirm.`)
  if (u.agencyRole === 'super_admin' && (await otherActiveSuperAdmins(id)) === 0) fail(page(id), 'There must always be at least one super admin.')
  await audit(me, 'user.delete', u, { email: u.email, role: ROLE_LABEL[roleOf(u)] })
  // what they made stays: deliverables, comments and history keep their text and lose only the link to this person
  await db.delete(users).where(eq(users.id, id))
  done('/agency/users', `${u.username} was deleted`)
}

// ── which client accounts a client login can open
export async function addAccess(id: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (u.agencyRole) fail(page(id), 'Team members already see every client.')
  const clientId = String(fd.get('clientId') ?? ''), role = fd.get('access') === 'viewer' ? 'viewer' : 'approver'
  const c = isUuid(clientId) ? await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { id: true, name: true } }) : undefined
  if (!c) fail(page(id), 'Pick a client.')
  await db.insert(clientMembers).values({ clientId: c!.id, userId: id, role }).onConflictDoUpdate({ target: [clientMembers.clientId, clientMembers.userId], set: { role } })
  await audit(me, 'user.access_add', u, { client: c!.name, access: role })
  done(page(id), `Can open ${c!.name}`)
}
export async function setAccessRole(id: string, clientId: string, fd: FormData) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (!isUuid(clientId)) fail(page(id), 'Pick a client.')
  const role = fd.get('access') === 'viewer' ? 'viewer' : 'approver'
  await db.update(clientMembers).set({ role }).where(and(eq(clientMembers.userId, id), eq(clientMembers.clientId, clientId)))
  await audit(me, 'user.access_role', u, { clientId, access: role })
  done(page(id), 'Access updated')
}
export async function removeAccess(id: string, clientId: string) {
  const me = await requireSuperAdmin()
  const u = await target(id)
  if (!isUuid(clientId)) fail(page(id), 'Pick a client.')
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { name: true } })
  await db.delete(clientMembers).where(and(eq(clientMembers.userId, id), eq(clientMembers.clientId, clientId)))
  await audit(me, 'user.access_remove', u, { client: c?.name ?? clientId })
  done(page(id), 'Access removed')
}

// the Page access grid: every active team member's level on every page, saved together (super admins always have all)
export async function savePageAccess(fd: FormData) {
  const me = await requireSuperAdmin()
  const team = await db.select({ id: users.id, username: users.username, name: users.name, pageAccess: users.pageAccess }).from(users)
    .where(and(eq(users.agencyRole, 'team'), isNull(users.deactivatedAt)))
  let people = 0
  for (const u of team) {
    // only people whose column was on the page (someone added since keeps what they have)
    if (!PAGES.every((p) => fd.has(`${u.id}:${p.key}`))) continue
    const next = cleanAccess(Object.fromEntries(PAGES.map((p) => [p.key, fd.get(`${u.id}:${p.key}`)])))
    const changed = accessChanges(u.pageAccess, next)
    if (!changed.length) continue
    await db.update(users).set({ pageAccess: next, updatedAt: new Date() }).where(eq(users.id, u.id))
    await audit(me, 'user.page_access', u, { changed })
    people++
  }
  done('/agency/users/access', people ? `Access saved for ${people} ${people === 1 ? 'person' : 'people'}` : 'Nothing changed')
}
