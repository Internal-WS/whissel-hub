import { Header } from '@/components/Header'
import { requireAgency, isSuperAdmin } from '@/lib/perm'

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  return (
    <>
      <Header hub="marketing" nav={[
        { href: '/marketing', label: 'Clients', match: ['/marketing', '/marketing/clients', '/marketing/items'] },
        { href: '/marketing/qa', label: 'Quality Assurance' },
        { href: '/marketing/publishing', label: 'Publishing' },
        { href: '/marketing/leads', label: 'Leads' },
        ...(isSuperAdmin(me) ? [{ href: '/marketing/tasks', label: 'Tasks' }] : []),
      ]} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
