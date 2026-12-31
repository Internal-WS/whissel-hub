import { Header, type NavItem } from '@/components/Header'
import { requireAgency, can, isSuperAdmin } from '@/lib/perm'

// the menu shows only the pages this person may open (Page access); each page checks again for itself
export default async function SeoLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  const nav: (NavItem | false)[] = [
    can(me, 'clients') && { href: '/seo', label: 'Dashboard', match: ['/seo', '/seo/dashboard', '/seo/clients', '/seo/items', '/seo/plan'] },
    { href: '/seo/work', label: 'My work' },
    // planning starts from the Dashboard's Planning toggle; Plan stays in the menu only for planners without the Dashboard
    !can(me, 'clients') && (can(me, 'calendar', 'edit') || can(me, 'calendar', 'signoff')) && { href: '/seo/plan', label: 'Plan' },
    // Automations: the AI queue, with Content writing (by hand) and Publishing as its other two pages
    (can(me, 'writing') || can(me, 'publishing')) && { href: '/seo/automations', label: 'Automations', match: ['/seo/automations', '/seo/writing', '/seo/publishing'] },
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
