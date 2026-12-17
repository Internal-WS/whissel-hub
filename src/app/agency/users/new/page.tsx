import Link from 'next/link'
import { redirect } from 'next/navigation'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients } from '@/db/schema'
import { requireAgency, isSuperAdmin, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { ROLES } from '@/lib/accounts'
import { PRESETS } from '@/lib/access'
import { PageHead } from '@/components/PageHead'
import { Submit } from '@/components/Buttons'
import { PasswordField } from '@/components/PasswordField'
import { createUser } from '../actions'
import { RoleFields } from '../RoleFields'

export default async function NewUser() {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) redirect(withFlash(homeFor(me), 'err', 'Only a super admin can manage people.'))
  const list = await db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.active, true)).orderBy(asc(clients.name))
  return (
    <>
      <Link href="/agency/users" className="crumbs">← People and logins</Link>
      <PageHead title="Add a person" />
      <form action={createUser} className="panel grid max-w-2xl gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Name<input name="name" maxLength={120} autoComplete="off" /></label>
          <label>Email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
          <label className="sm:col-span-2">Username<input name="username" maxLength={40} autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder="Leave empty to use the part of the email before the @" /></label>
        </div>
        <RoleFields roles={ROLES} initial="team" clients={list} presets={PRESETS.map(({ key, label, who }) => ({ key, label, who }))} />
        <PasswordField label="First password" />
        <label className="flex items-center gap-3 font-normal"><input type="checkbox" name="mustChange" defaultChecked />They choose their own password when they first sign in</label>
        <div><Submit>Make the login</Submit></div>
        <p className="sm m-0">Give them the password in person or by phone, not in the same message as their username. Nobody at Whissel can see a password once it’s saved.</p>
      </form>
    </>
  )
}
