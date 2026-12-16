import { redirect } from 'next/navigation'
import { getMe } from '@/lib/perm'
import { LoginForm } from './LoginForm'

export default async function Login() {
  if (await getMe()) redirect('/')
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <LoginForm />
    </main>
  )
}
