'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

// the client's onboarding in two pages: the questionnaire, then access (?page=access). Both are rendered on the server;
// this only shows one at a time, so it works the same under the locked portal layout.
export function OnboardingPages({ questionnaire, access }: { questionnaire: React.ReactNode; access: React.ReactNode }) {
  const page = useSearchParams().get('page') === 'access' ? 'access' : 'q', path = usePathname()
  const tab = (k: 'q' | 'access', label: string) => (
    <Link href={k === 'access' ? `${path}?page=access` : path} aria-current={page === k ? 'page' : undefined}
      className={`rounded-lg px-4 py-2.5 text-sm font-semibold no-underline ${page === k ? 'bg-[linear-gradient(120deg,#ff9a1f,#ff4a1f)] text-white' : 'text-[#b5b1ac] hover:text-white'}`}>
      {label}
    </Link>
  )
  return (
    <>
      <nav aria-label="Onboarding" className="mb-5 flex w-fit gap-1 rounded-xl border border-line bg-[#141414] p-1">
        {tab('q', 'Questionnaire')}{tab('access', 'Access')}
      </nav>
      {page === 'access' ? access : questionnaire}
    </>
  )
}
