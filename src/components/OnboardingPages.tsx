'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

// the client's onboarding in two pages: the questionnaire, then access (?page=access). Both are rendered on the server;
// this only shows one at a time, so it works the same under the locked portal layout.
export function OnboardingPages({ questionnaire, access }: { questionnaire: React.ReactNode; access: React.ReactNode }) {
  const page = useSearchParams().get('page') === 'access' ? 'access' : 'q', path = usePathname()
  const tab = (k: 'q' | 'access', label: string) => (
    <Link href={k === 'access' ? `${path}?page=access` : path} aria-current={page === k ? 'page' : undefined}>{label}</Link>
  )
  return (
    <>
      <nav aria-label="Onboarding" className="seg mb-5">
        {tab('q', 'Questionnaire')}{tab('access', 'Access')}
      </nav>
      {page === 'access' ? access : questionnaire}
    </>
  )
}
