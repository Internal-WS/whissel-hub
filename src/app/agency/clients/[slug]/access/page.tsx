import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { clientMembers, users } from '@/db/schema'
import { requireClientAccess, requirePage, can, isSuperAdmin, requireAgencyHub } from '@/lib/perm'
import { ago, isMkt, shortUrl } from '@/lib/format'
import { AutoSubmit, Submit } from '@/components/Buttons'
import { PasswordField } from '@/components/PasswordField'
import { addMember, setMemberRole, removeMember } from '../../actions'

export default async function Access({ params }: { params: Promise<{ slug: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  const me = await requirePage('clients')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const admin = can(me, 'clients', 'edit')
  const people = await db.select({ id: users.id, email: users.email, name: users.name, username: users.username, lastLoginAt: users.lastLoginAt, deactivatedAt: users.deactivatedAt, role: clientMembers.role, since: clientMembers.createdAt })
    .from(clientMembers).innerJoin(users, eq(users.id, clientMembers.userId)).where(eq(clientMembers.clientId, client.id)).orderBy(users.email)
  const seo = client.contentTypes.some((t) => !isMkt(t.kind)), mkt = client.contentTypes.some((t) => isMkt(t.kind))
  const roleSelect = (cur: string, name = 'role') => <select name={name} defaultValue={cur} aria-label="Access level" className="w-auto min-h-9"><option value="approver">Can approve</option><option value="viewer">View only</option></select>
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="panel">
        <h2>People with a portal login ({people.length})</h2>
        {people.length ? (
          <ul className="m-0 list-none p-0">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2.5 border-b border-line py-2.5 last:border-b-0">
                <div className="grid min-w-0 flex-1"><b>{isSuperAdmin(me) ? <a href={`/agency/users/${p.id}`} className="no-underline hover:underline">{p.name || p.email}</a> : p.name || p.email}</b><span className="text-xs text-muted">{p.username} · {p.email} · {p.deactivatedAt ? <span className="text-red">login turned off</span> : p.lastLoginAt ? `signed in ${ago(p.lastLoginAt)}` : 'hasn’t signed in yet'}</span></div>
                {admin ? <>
                  <form action={setMemberRole.bind(null, client.id, p.id)}><AutoSubmit>{roleSelect(p.role)}</AutoSubmit></form>
                  <form action={removeMember.bind(null, client.id, p.id)}><Submit className="btn btn-ghost btn-sm btn-danger" confirm={`Remove ${p.email}’s portal access?`}>Remove</Submit></form>
                </> : <span className="sm">{p.role === 'viewer' ? 'View only' : 'Can approve'}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="sm">Nobody from this client can sign in yet.</p>}
      </section>
      <section className="panel">
        <h2>Add someone</h2>
        {admin ? (
          <form action={addMember.bind(null, client.id)} className="grid gap-4">
            <label>Email<input type="email" name="email" required autoComplete="off" placeholder={`name@${shortUrl(client.website).split('/')[0] || 'company.com'}`} /></label>
            <label>Access{roleSelect('approver')}</label>
            <fieldset className="grid gap-4 rounded-lg border border-line p-4">
              <legend className="px-1 text-sm font-semibold">If they don’t have a login yet</legend>
              <label>Name<input name="name" placeholder="Optional" autoComplete="off" /></label>
              <label>Username<input name="username" maxLength={40} autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder="Leave empty to use the part of the email before the @" /></label>
              <PasswordField label="First password" required={false} />
            </fieldset>
            <div><Submit>Give portal access</Submit></div>
            <p className="sm m-0">They sign in at the hub with their username (or email) and password, and choose their own password the first time. Give them the password in person or by phone, not in the same email as the username. If the email already has a login, they just get access to this account.</p>
          </form>
        ) : <p className="sm">Giving portal access needs All clients: Edit.</p>}
        <h3 className="mt-5 mb-1.5 font-sans text-base font-bold">What they see</h3>
        <ul className="sm m-0 list-disc pl-5">
          <li>{seo ? `SEO deliverables to review${client.seoClientApproval ? '' : ' (approval is off: they only see approved work)'}, analytics and strategy` : 'No SEO'}</li>
          <li>{mkt || client.reportInPortal ? `Marketing tab${client.reportInPortal ? ' with running ads and the monthly report' : ''}` : 'No marketing'}</li>
        </ul>
      </section>
    </div>
  )
}
