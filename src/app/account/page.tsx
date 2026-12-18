import Link from 'next/link'
import { signOut } from '@/auth'
import { clearViewAs } from '@/lib/viewAs'
import { requireUser, homeFor, can } from '@/lib/perm'
import { longDay, ago } from '@/lib/format'
import { when } from '@/lib/seo'
import { liveConnections } from '@/lib/oauth'
import { Submit } from '@/components/Buttons'
import { PasswordForm } from './PasswordForm'
import { disconnectApp } from './actions'

const ROLE: Record<string, string> = { super_admin: 'Super admin', team: 'Team' }

export default async function Account() {
  const me = await requireUser({ allowPasswordChange: true })
  const home = me.agencyRole ? homeFor(me) : '/portal'
  const apps = me.agencyRole ? await liveConnections(me) : []
  return (
    <main className="grid min-h-screen place-items-center px-6 py-10">
      <div className="grid w-full max-w-lg gap-4">
        <div className="flex items-center justify-between gap-3">
          <img src="/brand/whissel-logo.svg" alt="Whissel Strategies" className="h-8 w-auto" />
          {!me.mustChangePassword && <Link href={home} className="btn btn-sm btn-ghost">← Back to the hub</Link>}
        </div>
        <section className="panel grid gap-3">
          <h1 className="text-5xl">Your account</h1>
          {me.mustChangePassword && <p className="note-warn m-0">Your password was set by someone at Whissel. Choose your own before you carry on.</p>}
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Name</dt><dd className="m-0">{me.name || '—'}</dd>
            <dt className="text-muted">Username</dt><dd className="m-0 font-mono">{me.username}</dd>
            <dt className="text-muted">Email</dt><dd className="m-0">{me.email}</dd>
            <dt className="text-muted">Access</dt><dd className="m-0">{me.agencyRole ? ROLE[me.agencyRole] : me.memberships.map((m) => m.name).join(', ') || 'No client accounts yet'}</dd>
            <dt className="text-muted">Password set</dt><dd className="m-0">{me.passwordChangedAt ? longDay(me.passwordChangedAt) : '—'}</dd>
            <dt className="text-muted">Signed in</dt><dd className="m-0">{me.lastLoginAt ? when(me.lastLoginAt) : '—'}</dd>
          </dl>
          <p className="sm m-0">To change your name, username or email, ask a Whissel super admin.</p>
        </section>
        <section className="panel">
          <h2>Change your password</h2>
          <PasswordForm username={me.username} />
        </section>
        {me.agencyRole && (apps.length > 0 || can(me, 'connector')) && (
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
                    <form action={disconnectApp.bind(null, a.id)}><Submit className="btn btn-ghost btn-sm btn-danger" confirm={`Disconnect ${a.app}? It stops working with the hub until you connect it again.`}>Disconnect</Submit></form>
                  </li>
                ))}
              </ul>
            ) : <p className="sm m-0">Not connected. To use the hub from Claude or Grok, add it as a connector there (docs/connector.md has the steps).</p>}
            <p className="sm mb-0 mt-3">Changing your password disconnects them too.</p>
          </section>
        )}
        <form action={async () => { 'use server'; await clearViewAs(); await signOut({ redirectTo: '/login' }) }} className="justify-self-end">
          <button className="btn btn-sm btn-ghost">Sign out</button>
        </form>
      </div>
    </main>
  )
}
