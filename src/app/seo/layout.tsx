import { Header, type NavItem } from '@/components/Header'
import { requireAgency, can, isSuperAdmin } from '@/lib/perm'

// the menu shows only the pages this person may open (Page access); each page checks again for itself
export default async function SeoLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  const nav: (NavItem | false)[] = [
    isSuperAdmin(me) && { href: '/seo/dashboard', label: 'Dashboard' },
    can(me, 'clients') && { href: '/seo', label: 'Clients', match: ['/seo', '/seo/clients', '/seo/items'] },
    (can(me, 'calendar', 'edit') || can(me, 'calendar', 'signoff')) && { href: '/seo/plan', label: 'Plan' },
    can(me, 'writing') && { href: '/seo/writing', label: 'Content writing' },
    can(me, 'qa') && { href: '/seo/qa', label: 'Quality Assurance' },
    can(me, 'publishing') && { href: '/seo/publishing', label: 'Publishing' },
    can(me, 'reports') && { href: '/seo/reports', label: 'Reports' },
    isSuperAdmin(me) && { href: '/seo/tasks', label: 'Tasks' },
  ]
  return (
    <>
      <Header hub="seo" nav={nav.filter((x): x is NavItem => !!x)} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
