import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { asc, desc, eq, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users, clientMembers, clients, auditLog } from '@/db/schema'
import { requireAgency, isSuperAdmin, userColumns, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { ROLES, ROLE_LABEL, roleOf } from '@/lib/accounts'
import { PAGES, LEVEL_LABEL } from '@/lib/access'
import { AUDIT_LABEL } from '@/lib/audit'
import { liveConnections } from '@/lib/oauth'
import { ago, longDay } from '@/lib/format'
import { when } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { AutoSubmit, Submit } from '@/components/Buttons'
import { PasswordField } from '@/components/PasswordField'
import { RoleFields } from '../RoleFields'
import {
  updateUser, setRole, resetPassword, unlockUser, signOutEverywhere, setActive, deleteUser, addAccess, setAccessRole, removeAccess, disconnectUserApp,
} from '../actions'

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) redirect(withFlash(homeFor(me), 'err', 'Only a super admin can manage people.'))
  const { id } = await params
  const [u] = await db.select({ ...userColumns, hasPassword: sql<boolean>`${users.passwordHash} is not null` }).from(users).where(eq(users.id, id)).limit(1)
  if (!u) notFound()
  const [access, allClients, log, apps] = await Promise.all([
    db.select({ clientId: clientMembers.clientId, role: clientMembers.role, since: clientMembers.createdAt, name: clients.name, slug: clients.slug, active: clients.active })
      .from(clientMembers).innerJoin(clients, eq(clients.id, clientMembers.clientId)).where(eq(clientMembers.userId, id)).orderBy(asc(clients.name)),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name)),
    db.select().from(auditLog).where(or(eq(auditLog.targetUserId, id), eq(auditLog.actorId, id))).orderBy(desc(auditLog.at)).limit(40),
    liveConnections(u),
  ])
  const self = u.id === me.id, role = roleOf(u)
  const locked = !!u.lockedUntil && u.lockedUntil.getTime() > Date.now()
  const accessSelect = (cur = 'approver') => <select name="access" defaultValue={cur} aria-label="Access level" className="w-auto min-h-9"><option value="approver">Can approve</option><option value="viewer">View only</option></select>
  return (
    <>
      <Link href="/agency/users" className="crumbs">← People and logins</Link>
      <PageHead title={u.name || u.username}>
        {u.deactivatedAt ? <span className="pill pill-red">Turned off {longDay(u.deactivatedAt)}</span> : locked ? <span className="pill pill-amber">Locked</span> : <span className="pill">{ROLE_LABEL[role]}</span>}
      </PageHead>
      {self && <p className="note-warn mb-4">This is you. Change your own password on <Link href="/account">Your account</Link>; another super admin has to change your role.</p>}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <section className="panel">
            <h2>Details</h2>
            <form action={updateUser.bind(null, u.id)} className="grid gap-4">
              <label>Name<input name="name" defaultValue={u.name ?? ''} maxLength={120} /></label>
              <label>Username<input name="username" defaultValue={u.username} required maxLength={40} autoCapitalize="none" spellCheck={false} /></label>
              <label>Email<input name="email" type="email" defaultValue={u.email} required maxLength={254} /></label>
              <div><Submit>Save details</Submit></div>
            </form>
          </section>

          <section className="panel">
            <h2>Role and QA steps</h2>
            {self ? <p className="sm">You’re a {ROLE_LABEL[role].toLowerCase()}. Another super admin can change that.</p> : (
              <form action={setRole.bind(null, u.id)} className="grid gap-4">
                <RoleFields roles={ROLES} initial={role} flags={u} />
                <div><Submit confirm={role === 'client' ? undefined : 'Save the role? Making someone a client login removes them from the team.'}>Save role</Submit></div>
              </form>
            )}
          </section>

          {role !== 'client' && (
            <section className="panel">
              <h2>Page access</h2>
              {role === 'super_admin' ? <p className="sm m-0">Super admins can open every page and do everything.</p> : (() => {
                const open = PAGES.filter((p) => (u.pageAccess?.[p.key] ?? 'none') !== 'none')
                return open.length ? (
                  <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">{open.map((p) => <div key={p.key} className="contents"><dt className="text-muted">{p.label}</dt><dd className="m-0">{LEVEL_LABEL[u.pageAccess![p.key]!]}</dd></div>)}</dl>
                ) : <p className="note-warn m-0">No pages yet: they can sign in but can’t open anything.</p>
              })()}
              {role === 'team' && <Link href="/agency/users/access" className="btn btn-sm mt-3">Change page access</Link>}
            </section>
          )}

          {role === 'client' && (
            <section className="panel">
              <h2>Client accounts they can open</h2>
              {access.length ? (
                <ul className="m-0 list-none p-0">
                  {access.map((a) => (
                    <li key={a.clientId} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2.5 last:border-b-0">
                      <div className="grid min-w-0 flex-1"><Link href={`/agency/clients/${a.slug}/access`} className="font-bold no-underline hover:underline">{a.name}</Link><span className="text-xs text-muted">since {longDay(a.since)}{a.active ? '' : ' · client not active'}</span></div>
                      <form action={setAccessRole.bind(null, u.id, a.clientId)}><AutoSubmit>{accessSelect(a.role)}</AutoSubmit></form>
                      <form action={removeAccess.bind(null, u.id, a.clientId)}><Submit className="btn btn-ghost btn-sm btn-danger" confirm={`Remove access to ${a.name}?`}>Remove</Submit></form>
                    </li>
                  ))}
                </ul>
              ) : <p className="sm">None yet. They’ll see “No access yet” when they sign in.</p>}
              <form action={addAccess.bind(null, u.id)} className="mt-3 flex flex-wrap items-end gap-2.5">
                <label className="min-w-48 flex-1">Add a client<select name="clientId" required defaultValue=""><option value="" disabled>Choose…</option>{allClients.filter((c) => !access.some((a) => a.clientId === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                {accessSelect()}
                <Submit className="btn btn-sm">Give access</Submit>
              </form>
            </section>
          )}
        </div>

        <div className="grid gap-4">
          <section className="panel">
            <h2>Sign-in</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted">Last sign-in</dt><dd className="m-0">{u.lastLoginAt ? `${when(u.lastLoginAt)} (${ago(u.lastLoginAt)})` : 'Never'}</dd>
              <dt className="text-muted">Password</dt><dd className="m-0">{!u.hasPassword ? <span className="text-amber">Not set: they can’t sign in yet</span> : `Set ${u.passwordChangedAt ? longDay(u.passwordChangedAt) : ''}${u.mustChangePassword ? ' · they must change it when they sign in' : ''}`}</dd>
              <dt className="text-muted">Wrong tries</dt><dd className="m-0">{locked ? <span className="text-amber">Locked until {when(u.lockedUntil)}</span> : u.failedLogins ? `${u.failedLogins} in a row` : 'None'}</dd>
              <dt className="text-muted">Login made</dt><dd className="m-0">{longDay(u.createdAt)}</dd>
            </dl>
            {!self && (
              <div className="mt-3 flex flex-wrap gap-2">
                {(locked || u.failedLogins > 0) && <form action={unlockUser.bind(null, u.id)}><Submit className="btn btn-sm">Unlock</Submit></form>}
                <form action={signOutEverywhere.bind(null, u.id)}><Submit className="btn btn-sm" confirm="Sign them out on every device?">Sign out everywhere</Submit></form>
              </div>
            )}
          </section>

          {role !== 'client' && (
            <section className="panel">
              <h2>Claude and Grok</h2>
              {apps.length ? (
                <ul className="m-0 list-none p-0">
                  {apps.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2.5 last:border-b-0">
                      <div className="grid min-w-0 flex-1">
                        <span className="font-bold">{a.app}</span>
                        <span className="text-xs text-muted">Connected {longDay(a.createdAt)} · {a.lastUsedAt ? `last used ${ago(a.lastUsedAt)}` : 'not used yet'}</span>
                      </div>
                      <form action={disconnectUserApp.bind(null, u.id, a.id)}><Submit className="btn btn-ghost btn-sm btn-danger" confirm={`Disconnect ${a.app} for ${u.username}?`}>Disconnect</Submit></form>
                    </li>
                  ))}
                </ul>
              ) : <p className="sm m-0">Not connected.</p>}
              <p className="sm mb-0 mt-3">Whether they can connect at all is “Claude and Grok connector” in Page access. Signing them out everywhere disconnects these too.</p>
            </section>
          )}

          {!self && (
            <section className="panel">
              <h2>{u.hasPassword ? 'Reset password' : 'Set a password'}</h2>
              <form action={resetPassword.bind(null, u.id)} className="grid gap-4">
                <PasswordField label="New password" />
                <label className="flex items-center gap-3 font-normal"><input type="checkbox" name="mustChange" defaultChecked />They choose their own password when they next sign in</label>
                <div><Submit confirm="Set this password? They’ll be signed out everywhere.">Set password</Submit></div>
              </form>
            </section>
          )}

          {!self && (
            <section className="panel">
              <h2>Turn off or delete</h2>
              {u.deactivatedAt ? (
                <form action={setActive.bind(null, u.id, true)} className="grid gap-2">
                  <p className="sm m-0">Turned off {longDay(u.deactivatedAt)}. Their work and history are kept.</p>
                  <div><Submit className="btn btn-sm">Turn back on</Submit></div>
                </form>
              ) : (
                <form action={setActive.bind(null, u.id, false)} className="grid gap-2">
                  <p className="sm m-0">Turning a login off signs them out and stops them signing in. Everything they did stays, and you can turn it back on.</p>
                  <div><Submit className="btn btn-sm btn-danger" confirm={`Turn off ${u.username}’s login?`}>Turn off</Submit></div>
                </form>
              )}
              <form action={deleteUser.bind(null, u.id)} className="mt-4 grid gap-2 border-t border-line pt-4">
                <p className="sm m-0">Deleting removes the login for good. Deliverables, comments and history they wrote stay, without their name linked. Turning it off is usually better.</p>
                <label>Type <span className="font-mono">{u.username}</span> to delete<input name="confirm" autoComplete="off" autoCapitalize="none" spellCheck={false} required /></label>
                <div><Submit className="btn btn-sm btn-danger" confirm={`Delete ${u.username} for good?`}>Delete login</Submit></div>
              </form>
            </section>
          )}

          <section className="panel">
            <h2>Activity</h2>
            {log.length ? (
              <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">
                {log.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-x-2">
                    <span className="text-muted">{when(e.at)}</span>
                    <span>{AUDIT_LABEL[e.action] ?? e.action}{e.targetUserId !== u.id && e.target ? ` · ${e.target}` : ''}</span>
                    <span className="text-muted">{e.actorId === u.id && e.targetUserId === u.id ? '' : `by ${e.actor ?? 'system'}`}{detailText(e.details)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="sm">Nothing yet.</p>}
          </section>
        </div>
      </div>
    </>
  )
}

// a short, readable version of an audit entry's details (never holds a password)
function detailText(d: Record<string, unknown>) {
  const parts: string[] = []
  if (typeof d.from === 'string' && typeof d.to === 'string' && d.from !== d.to) parts.push(`${d.from} → ${d.to}`)
  if (typeof d.client === 'string') parts.push(d.client)
  if (typeof d.access === 'string') parts.push(d.access === 'viewer' ? 'view only' : 'can approve')
  if (Array.isArray(d.changed)) parts.push(`changed ${d.changed.join(', ')}`)
  for (const k of ['step', 'workflow', 'type', 'owners', 'app'] as const) if (typeof d[k] === 'string') parts.push(d[k] as string)
  if (typeof d.items === 'number') parts.push(`${d.items} ${d.items === 1 ? 'item' : 'items'}`)
  if (d.mustChange === true) parts.push('must change it')
  return parts.length ? ` · ${parts.join(' · ')}` : ''
}
