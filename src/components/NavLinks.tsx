'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

// top tabs: a tab is "on" when the address starts with its path (and matches its ?view, if it has one)
export function NavLinks({ items }: { items: { href: string; label: string; match?: string[]; exact?: boolean }[] }) {
  const path = usePathname(), params = useSearchParams()
  const isOn = (it: { href: string; match?: string[]; exact?: boolean }) => {
    const [p, q] = it.href.split('?')
    if (q) return path === p && params.toString() === q
    // a hub's own root (/agency, /seo) only matches itself, so it doesn't light up on every page of the hub
    return (it.match ?? [p]).some((m) => path === m || (!it.exact && m.split('/').length > 2 && path.startsWith(m + '/'))) && !(p === '/agency' && params.get('view'))
  }
  return (
    <nav aria-label="Sections" className="flex min-w-0 flex-1 justify-center">
      <div className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-line bg-[#141414] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((n) => { const on = isOn(n)
          return <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined}
            className={`flex-none rounded-lg px-2.5 py-2 text-sm font-semibold whitespace-nowrap no-underline ${on ? 'bg-grad text-white' : 'text-[#b5b1ac] hover:text-white'}`}>{n.label}</Link> })}
      </div>
    </nav>
  )
}
