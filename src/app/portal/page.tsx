import { redirect } from 'next/navigation'
import { requireUser, homeFor } from '@/lib/perm'
import { signOut } from '@/auth'

// the portal's front door: straight to the client's account (the first one, if they have several)
export default async function Portal() {
  const me = await requireUser()
  if (me.memberships.length) redirect(`/portal/${me.memberships[0].slug}`)
  if (me.agencyRole) redirect(homeFor(me))
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="panel grid w-full max-w-md gap-3 p-7">
        <img src="/brand/whissel-logo.svg" alt="Whissel Strategies" className="h-8 w-auto justify-self-start" />
        <h1 className="text-5xl">No access yet</h1>
        <p className="muted">You’re signed in as {me.email}, but this login isn’t linked to an account yet. Ask your Whissel Strategies contact to add you.</p>
        <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }) }}><button className="btn btn-ghost btn-sm">Sign out</button></form>
      </div>
    </main>
  )
}
