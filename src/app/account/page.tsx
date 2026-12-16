import Link from 'next/link'
import { signOut } from '@/auth'
import { requireUser } from '@/lib/perm'
import { longDay } from '@/lib/format'
import { when } from '@/lib/seo'
import { PasswordForm } from './PasswordForm'

const ROLE: Record<string, string> = { super_admin: 'Super admin', admin: 'Admin', team: 'Team' }

export default async function Account() {
  const me = await requireUser({ allowPasswordChange: true })
  const home = me.agencyRole ? '/agency' : '/portal'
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
        <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }) }} className="justify-self-end">
          <button className="btn btn-sm btn-ghost">Sign out</button>
        </form>
      </div>
    </main>
  )
}
