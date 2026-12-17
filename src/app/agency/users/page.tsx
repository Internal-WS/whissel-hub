import Link from 'next/link'
import { redirect } from 'next/navigation'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { users, clientMembers, clients } from '@/db/schema'
import { requireAgency, isSuperAdmin, userColumns, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { ROLES, ROLE_LABEL, roleOf } from '@/lib/accounts'
import { ago } from '@/lib/format'
import { PageHead } from '@/components/PageHead'
import { RowLink } from '@/components/Buttons'

const FILTERS = [['', 'Everyone'], ['team', 'Team'], ['clients', 'Client logins'], ['off', 'Turned off']] as const
const ORDER = { super_admin: 0, team: 1, client: 2 }

export default async function Users({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) redirect(withFlash(homeFor(me), 'err', 'Only a super admin can manage people.'))
  const { s = '', q = '' } = await searchParams
  const [rows, members] = await Promise.all([
    db.select({ ...userColumns, hasPassword: sql<boolean>`${users.passwordHash} is not null` }).from(users),
    db.select({ userId: clientMembers.userId, name: clients.name }).from(clientMembers).innerJoin(clients, eq(clients.id, clientMembers.clientId)).orderBy(clients.name),
  ])
  const access = new Map<string, string[]>()
  for (const m of members) access.set(m.userId, [...(access.get(m.userId) ?? []), m.name])
  const now = Date.now()
  const match = (u: (typeof rows)[number], f: string) =>
    f === 'team' ? !!u.agencyRole && !u.deactivatedAt : f === 'clients' ? !u.agencyRole && !u.deactivatedAt : f === 'off' ? !!u.deactivatedAt : true
  const needle = q.trim().toLowerCase()
  const list = rows
    .filter((u) => match(u, s) && (!needle || [u.name, u.username, u.email, ...(access.get(u.id) ?? [])].some((v) => v?.toLowerCase().includes(needle))))
    .sort((a, b) => ORDER[roleOf(a)] - ORDER[roleOf(b)] || (a.name || a.username).localeCompare(b.name || b.username))
  const status = (u: (typeof rows)[number]) =>
    u.deactivatedAt ? <span className="pill pill-red">Turned off</span>
      : u.lockedUntil && u.lockedUntil.getTime() > now ? <span className="pill pill-amber">Locked</span>
        : !u.hasPassword ? <span className="pill pill-amber">No password</span>
          : u.mustChangePassword ? <span className="pill pill-blue">Must change password</span>
            : <span className="pill pill-green">Active</span>
  return (
    <>
      <PageHead title="People and logins"><div className="flex gap-2"><Link href="/agency/users/access" className="btn">Page access</Link><Link href="/agency/users/new" className="btn btn-primary">+ Add a person</Link></div></PageHead>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <nav className="chips" aria-label="Filter">
          {FILTERS.map(([k, l]) => <Link key={k} href={`/agency/users${k ? `?s=${k}` : ''}`} aria-current={s === k ? 'page' : undefined}>{l}<b>{rows.filter((u) => match(u, k)).length}</b></Link>)}
        </nav>
        <form className="flex gap-2" role="search">
          {s && <input type="hidden" name="s" value={s} />}
          <input name="q" defaultValue={q} placeholder="Name, username, email or client" aria-label="Search people" className="w-72" />
          <button className="btn btn-sm">Search</button>
        </form>
      </div>
      <div className="panel overflow-x-auto p-1.5">
        <table className="table">
          <thead><tr><th>Person</th><th>Username</th><th>Role</th><th>Client access</th><th>Last sign-in</th><th>Status</th><th aria-label="Open" /></tr></thead>
          <tbody>
            {list.map((u) => (
              <RowLink key={u.id} href={`/agency/users/${u.id}`}>
                <td><div className="grid min-w-0 gap-0.5"><Link href={`/agency/users/${u.id}`} className="font-bold no-underline hover:underline">{u.name || u.username}</Link><span className="text-xs text-muted">{u.email}</span></div></td>
                <td className="font-mono text-[13px]">{u.username}</td>
                <td>{ROLE_LABEL[roleOf(u)]}{u.id === me.id && <span className="sm"> (you)</span>}</td>
                <td className="text-[13px] text-muted">{u.agencyRole ? 'Every client' : access.get(u.id)?.join(', ') || <span className="text-amber">None yet</span>}</td>
                <td className="text-[13px] text-muted">{u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</td>
                <td>{status(u)}</td>
                <td className="w-6 text-right text-xl text-muted" aria-hidden>›</td>
              </RowLink>
            ))}
            {!list.length && <tr><td colSpan={7} className="py-10 text-center text-muted">Nobody matches.</td></tr>}
          </tbody>
        </table>
      </div>
      <section className="panel mt-4">
        <h2>Roles</h2>
        <dl className="grid gap-2 sm:grid-cols-2">
          {ROLES.map((r) => <div key={r.key}><dt className="font-bold">{r.label}</dt><dd className="sm m-0">{r.hint}</dd></div>)}
        </dl>
        <p className="sm mt-3 mb-0">What each team member can open and do is set on <Link href="/agency/users/access">Page access</Link>. Who does each SEO check (QA1, QA2, Final QA) is set on <Link href="/agency/workflows">Workflows</Link>, and the marketing reviewer on each team member’s page; passing or sending back also takes QA: Sign off. Clients only see work that has passed internal QA.</p>
      </section>
    </>
  )
}
