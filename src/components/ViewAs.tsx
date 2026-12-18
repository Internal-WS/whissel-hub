// The "View as" switch beside Your account (super admins only), and the bar shown on every page while it's on.
import { asc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { clientMembers, clients, users } from '@/db/schema'
import { getMe, signedInMe } from '@/lib/perm'
import { startViewAs, stopViewAs } from '@/actions/viewAs'
import { AutoSubmit } from './Buttons'

export async function ViewAsSwitch() {
  const real = await signedInMe()
  if (real?.agencyRole !== 'super_admin') return null
  const current = (await getMe())?.id ?? real.id
  const rows = await db.select({ id: users.id, name: users.name, username: users.username, role: users.agencyRole, client: clients.name })
    .from(users).leftJoin(clientMembers, eq(clientMembers.userId, users.id)).leftJoin(clients, eq(clients.id, clientMembers.clientId))
    .where(isNull(users.deactivatedAt)).orderBy(asc(users.name), asc(users.username))
  const people = new Map<string, { name: string; role: string | null; clients: string[] }>()
  for (const r of rows) {
    const p = people.get(r.id) ?? { name: r.name || r.username, role: r.role, clients: [] }
    if (r.client) p.clients.push(r.client)
    people.set(r.id, p)
  }
  const list = [...people].filter(([id]) => id !== real.id)
  const team = list.filter(([, p]) => p.role), portal = list.filter(([, p]) => !p.role)
  return (
    <form action={startViewAs}>
      <AutoSubmit>
        <select name="user" defaultValue={current} aria-label="View the hub as" className="h-[34px] min-h-0 w-auto max-w-52 py-0 text-sm">
          <option value={real.id}>View as: me</option>
          {team.length > 0 && <optgroup label="Team">{team.map(([id, p]) => <option key={id} value={id}>{p.name}{p.role === 'super_admin' ? ' (super admin)' : ''}</option>)}</optgroup>}
          {portal.length > 0 && <optgroup label="Client logins">{portal.map(([id, p]) => <option key={id} value={id}>{p.name}{p.clients.length ? ` · ${p.clients.join(', ')}` : ''}</option>)}</optgroup>}
        </select>
      </AutoSubmit>
      <noscript><button className="btn btn-sm">Go</button></noscript>
    </form>
  )
}

export async function ViewAsBar() {
  const me = await getMe()
  if (!me?.viewAs) return null
  return (
    <div className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-3 bg-amber-bg px-4 py-2 text-sm text-amber">
      <span>You’re viewing the hub as <b>{me.name || me.username}</b>{me.agencyRole ? '' : ' (client login)'}. Changes are off.</span>
      <form action={stopViewAs}><button className="btn btn-sm">Switch back to {me.viewAs.by.name}</button></form>
    </div>
  )
}
