import Link from 'next/link'
import { signOut } from '@/auth'
import { Suspense } from 'react'
import { HubSwitcher } from './HubSwitcher'
import { getMe, homeFor, hubLinks } from '@/lib/perm'
import { NavLinks } from './NavLinks'

export type NavItem = { href: string; label: string; match?: string[] }

// the logo goes to the person's first page; the hub switcher lists only the hubs they can open (Page access)
export async function Header({ hub, nav }: { hub: 'seo' | 'marketing' | 'agency'; nav: NavItem[] }) {
  const me = await getMe()
  const links = me ? hubLinks(me) : { seo: null, marketing: null, agency: null }
  return (
    <header className="relative bg-black shadow-[0_6px_24px_rgba(0,0,0,.35)] after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-[linear-gradient(120deg,#ff9a1f,#ff4a1f)]">
      <div className="wrap flex flex-wrap items-center justify-between gap-4 py-4">
        <div className="flex items-center gap-4">
          <Link href={me ? homeFor(me) : '/'} aria-label="Whissel Strategies"><img src="/brand/whissel-logo.svg" alt="Whissel Strategies" width={160} height={28} className="h-7 w-auto" /></Link>
          <span className="h-7 w-px bg-line" />
          <HubSwitcher current={hub} links={links} />
        </div>
        <Suspense><NavLinks items={nav} /></Suspense>
        <div className="flex items-center gap-2">
          <Link href="/account" className="btn btn-sm border-line bg-[#1a1a1a]">Your account</Link>
          <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }) }}>
            <button className="btn btn-sm border-line bg-[#1a1a1a]">Sign out</button>
          </form>
        </div>
      </div>
    </header>
  )
}
