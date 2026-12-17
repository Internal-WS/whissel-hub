import { redirect } from 'next/navigation'
import { getMe, homeFor } from '@/lib/perm'

export default async function Home() {
  const me = await getMe()
  redirect(!me ? '/login' : me.agencyRole ? homeFor(me) : '/portal')
}
