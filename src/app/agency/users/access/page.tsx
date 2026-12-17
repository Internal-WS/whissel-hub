import Link from 'next/link'
import { redirect } from 'next/navigation'
import { and, asc, isNotNull, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { requireAgency, isSuperAdmin, homeFor } from '@/lib/perm'
import { withFlash } from '@/lib/flash'
import { PAGES, PRESETS } from '@/lib/access'
import { PageHead } from '@/components/PageHead'
import { AccessGrid } from './AccessGrid'

// who can open which page, and what they can do there (src/lib/access.ts). Super admins only; saved by savePageAccess.
export default async function PageAccess() {
  const me = await requireAgency()
  if (!isSuperAdmin(me)) redirect(withFlash(homeFor(me), 'err', 'Only a super admin can manage people.'))
  const team = await db.select({
    id: users.id, name: users.name, username: users.username, role: users.agencyRole, pageAccess: users.pageAccess,
    firstReviewer: users.firstReviewer, finalReviewer: users.finalReviewer, marketingReviewer: users.marketingReviewer,
  }).from(users).where(and(isNotNull(users.agencyRole), isNull(users.deactivatedAt))).orderBy(asc(users.agencyRole), asc(users.name), asc(users.username))
  const people = team.map((u) => ({
    id: u.id, name: u.name || u.username, full: u.role === 'super_admin', access: u.pageAccess ?? {},
    qa: [u.firstReviewer && 'QA1', u.finalReviewer && 'QA2', u.marketingReviewer && 'Marketing QA'].filter(Boolean).join(' · '),
  }))
  return (
    <>
      <Link href="/agency/users" className="crumbs">← People and logins</Link>
      <PageHead title="Page access" />
      <div className="mb-4 grid max-w-[90ch] gap-1.5 text-sm text-muted">
        <p className="m-0">What each team member can open, and what they can do there. <b className="text-ink">View</b> shows the page. <b className="text-ink">Edit</b> lets them change things on it. <b className="text-ink">Sign off</b> lets them pass or send back work, at the QA steps ticked on their own page (the QA1, QA2 and Marketing QA under each name).</p>
        <p className="m-0">Super admins can always do everything. Pages someone can’t open are hidden from their menus. Changes apply the next time they open a page.</p>
      </div>
      {people.length ? <AccessGrid people={people} pages={PAGES.map(({ key, label, hint, levels }) => ({ key, label, hint, levels: [...levels] }))} presets={PRESETS} />
        : <p className="panel text-muted">No active team members yet. <Link href="/agency/users/new">Add a person</Link>.</p>}
    </>
  )
}
