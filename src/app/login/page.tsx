import { redirect } from 'next/navigation'
import { getMe } from '@/lib/perm'
import { safeNext } from '@/lib/nextPath'
import { LoginForm } from './LoginForm'

// ?next= is only ever the connector's Allow page (src/lib/nextPath.ts), for people connecting Claude or Grok
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next: raw } = await searchParams
  const next = safeNext(Array.isArray(raw) ? raw[0] : raw)
  if (await getMe()) redirect(next ?? '/')
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <LoginForm next={next} />
    </main>
  )
}
