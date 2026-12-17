import { Header, type NavItem } from '@/components/Header'
import { requireAgency, can, isSuperAdmin } from '@/lib/perm'

// the menu shows only the pages this person may open (Page access); each page checks again for itself
export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  const nav: (NavItem | false)[] = [
    can(me, 'clients') && { href: '/agency', label: 'Clients', match: ['/agency', '/agency/clients'] },
    can(me, 'analytics') && { href: '/agency/analytics', label: 'Analytics' },
    can(me, 'pipeline') && { href: '/agency/pipeline', label: 'Pipeline' },
    can(me, 'onboarding') && { href: '/agency/onboarding', label: 'Onboarding' },
    isSuperAdmin(me) && { href: '/agency/workflows', label: 'Workflows' },
    isSuperAdmin(me) && { href: '/agency/users', label: 'Users', match: ['/agency/users'] },
  ]
  return (
    <>
      <Header hub="agency" nav={nav.filter((x): x is NavItem => !!x)} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
