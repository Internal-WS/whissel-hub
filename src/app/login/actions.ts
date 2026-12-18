'use server'
import { AuthError } from 'next-auth'
import { signIn } from '@/auth'
import { safeNext } from '@/lib/nextPath'

export type LoginState = { error?: string; username?: string }

const MESSAGES: Record<string, string> = {
  missing: 'Enter your username and password.',
  invalid: 'That username or password isn’t right.',
  locked: 'Too many wrong tries. Wait 15 minutes and try again, or ask a Whissel super admin to unlock your login.',
  rate: 'Too many sign-in tries from here. Wait 15 minutes and try again.',
  disabled: 'This login has been turned off. Ask Whissel Strategies if you still need access.',
}

export async function login(_prev: LoginState, fd: FormData): Promise<LoginState> {
  const username = String(fd.get('username') ?? '').trim().slice(0, 254)
  const password = String(fd.get('password') ?? '')
  if (!username || !password) return { error: MESSAGES.missing, username }
  try {
    // on success this redirects (by throwing Next's redirect, which must not be caught here): to the hub's start, or back
    // to the connector's Allow page when someone is connecting Claude or Grok
    await signIn('credentials', { username, password, redirectTo: safeNext(fd.get('next')) ?? '/' })
  } catch (e) {
    if (e instanceof AuthError) {
      const code = 'code' in e && typeof e.code === 'string' ? e.code : ''
      return { error: MESSAGES[code] ?? MESSAGES.invalid, username }
    }
    throw e
  }
  return {}
}
