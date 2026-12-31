import Link from 'next/link'
import { Suspense } from 'react'
import { portalContext } from '@/lib/portal'
import { getMe, isSuperAdmin } from '@/lib/perm'
import { ClientLogo } from '@/components/ClientLogo'
import { NavLinks } from '@/components/NavLinks'
import { AccountSwitch } from '@/components/AccountSwitch'
import { ViewAsSwitch } from '@/components/ViewAs'
import { OnboardingView } from './onboarding/OnboardingView'

export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await portalContext(slug), { client, team, locked } = ctx, base = `/portal/${slug}`
  // the team's way back: the Agency client page for super admins (the Agency Hub is theirs only), the SEO one for the rest
  const teamView = team ? (isSuperAdmin(await getMe()) ? `/agency/clients/${slug}` : `/seo/clients/${slug}`) : null
  const nav = locked ? [{ href: base, label: 'Onboarding' }] : [
    { href: base, label: 'Dashboard', exact: true },
    { href: `${base}/review`, label: 'Review', match: [`${base}/review`, `${base}/items`] },
    ...(ctx.seo ? [{ href: `${base}/analytics`, label: 'Analytics' }, { href: `${base}/strategy`, label: 'Strategy' }, { href: `${base}/reports`, label: 'Reports' }] : []),
    { href: `${base}/images`, label: 'Images' },
    ...(ctx.marketing ? [{ href: `${base}/marketing`, label: 'Marketing', match: [`${base}/marketing`] }] : []),
    ...(ctx.onboarding.length ? [{ href: `${base}/onboarding`, label: 'Onboarding' }] : []),
  ]
  return (
    <>
      <header className="sticky top-0 z-30 bg-black shadow-[0_6px_24px_rgba(0,0,0,.35)] after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-[linear-gradient(120deg,#ff9a1f,#ff4a1f)]">
        <div className="wrap flex flex-wrap items-center justify-between gap-4 py-4">
          <Link href={base} className="flex items-center gap-4 no-underline">
            <img src="/brand/whissel-logo.svg" alt="Whissel Strategies" width={160} height={28} className="h-7 w-auto" />
            <span className="h-7 w-px bg-line" />
            <span className="flex items-center gap-2.5"><ClientLogo client={client} size={30} /><b className="font-display text-[24px] leading-none font-normal tracking-wide text-white">{client.name}</b></span>
          </Link>
          <Suspense><NavLinks items={nav} /></Suspense>
          <div className="flex items-center gap-2">
            <ViewAsSwitch />
            {ctx.accounts.length > 1 && <AccountSwitch accounts={ctx.accounts} current={slug} />}
            {teamView && <Link href={teamView} className="btn btn-sm border-line bg-[#1a1a1a]">Back to team view</Link>}
            {!team && <Link href="/account" className="btn btn-sm border-line bg-[#1a1a1a]">Your account</Link>}
          </div>
        </div>
      </header>
      {team && <p className="bg-blue-bg py-2 text-center text-[13px] text-blue">You’re previewing the client portal. {locked ? 'Until every onboarding step (theirs and ours) is done, the client sees only the onboarding page.' : 'Clients see only work that has passed internal QA.'}</p>}
      <main className="wrap py-9">{locked ? <OnboardingView slug={slug} /> : children}</main>
    </>
  )
}
