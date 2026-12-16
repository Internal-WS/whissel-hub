import { Header } from '@/components/Header'
import { requireAgency, isSuperAdmin } from '@/lib/perm'

export default async function SeoLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAgency()
  return (
    <>
      <Header hub="seo" nav={[
        { href: '/seo', label: 'Clients', match: ['/seo', '/seo/clients', '/seo/items'] },
        { href: '/seo/qa', label: 'Quality Assurance' },
        { href: '/seo/publishing', label: 'Publishing' },
        ...(isSuperAdmin(me) ? [{ href: '/seo/tasks', label: 'Tasks' }] : []),
      ]} />
      <main className="wrap py-9">{children}</main>
    </>
  )
}
