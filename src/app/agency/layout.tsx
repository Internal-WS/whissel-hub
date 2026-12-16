import { Header } from '@/components/Header'
import { requireAgency, isSuperAdmin } from '@/lib/perm'

export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  return (
    <>
      <Header hub="agency" nav={[
        { href: '/agency', label: 'Clients', match: ['/agency', '/agency/clients'] },
        { href: '/agency/analytics', label: 'Analytics' },
        { href: '/agency/pipeline', label: 'Pipeline' },
        { href: '/agency/onboarding', label: 'Onboarding' },
        ...(isSuperAdmin(me) ? [{ href: '/agency/users', label: 'Users' }] : []),
      ]} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
