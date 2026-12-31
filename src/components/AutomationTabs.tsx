import Link from 'next/link'
import { requireAgency, can } from '@/lib/perm'

// the Automations tab's three pages: the AI queue, Content writing (by hand, the fallback) and Publishing. Each page
// checks its own access; the tabs show only the ones this person can open.
export async function AutomationTabs({ at }: { at: 'queue' | 'writing' | 'publishing' }) {
  const me = await requireAgency()
  const tabs = [
    ['queue', 'AI queue', '/seo/automations', can(me, 'writing') || can(me, 'publishing')],
    ['writing', 'Content writing', '/seo/writing', can(me, 'writing')],
    ['publishing', 'Publishing', '/seo/publishing', can(me, 'publishing')],
  ] as const
  return (
    <nav className="seg mb-6 w-fit" aria-label="Automations">
      {tabs.filter(([, , , ok]) => ok).map(([k, label, href]) => <Link key={k} href={href} aria-current={at === k ? 'page' : undefined}>{label}</Link>)}
    </nav>
  )
}
