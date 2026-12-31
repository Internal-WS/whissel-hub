import { Header, type NavItem } from '@/components/Header'
import { requireAgencyHub, can } from '@/lib/perm'

// the Agency Hub is super admins only (requireAgencyHub); each page checks again for itself
export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgencyHub()
  const nav: (NavItem | false)[] = [
    can(me, 'clients') && { href: '/agency', label: 'Clients', match: ['/agency', '/agency/clients'] },
    can(me, 'analytics') && { href: '/agency/analytics', label: 'Analytics' },
    can(me, 'onboarding') && { href: '/agency/onboarding', label: 'Onboarding' },
    { href: '/agency/workflows', label: 'Workflows' },
    { href: '/agency/skills', label: 'Claude skills' },
    { href: '/agency/users', label: 'Users', match: ['/agency/users'] },
  ]
  return (
    <>
      <Header hub="agency" nav={nav.filter((x): x is NavItem => !!x)} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
