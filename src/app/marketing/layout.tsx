import { Header, type NavItem } from '@/components/Header'
import { requireAgency, can, isSuperAdmin } from '@/lib/perm'

// one level for the whole Marketing Hub (Page access → Marketing Hub); each page checks it for itself
export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  const m = can(me, 'marketing')
  const nav: (NavItem | false)[] = [
    m && { href: '/marketing', label: 'Clients', match: ['/marketing', '/marketing/clients', '/marketing/items'] },
    m && { href: '/marketing/qa', label: 'Quality Assurance' },
    m && { href: '/marketing/publishing', label: 'Publishing' },
    m && { href: '/marketing/leads', label: 'Leads' },
    isSuperAdmin(me) && { href: '/marketing/tasks', label: 'Tasks' },
  ]
  return (
    <>
      <Header hub="marketing" nav={nav.filter((x): x is NavItem => !!x)} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
