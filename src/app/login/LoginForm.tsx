'use client'
import { useActionState } from 'react'
import { login, type LoginState } from './actions'

export function LoginForm({ next }: { next?: string | null }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {})
  return (
    <form action={action} className="panel grid w-full max-w-sm gap-4 p-7 shadow-2xl">
      <img src="/brand/whissel-logo.svg" alt="Whissel Strategies" className="h-8 w-auto justify-self-start" />
      <div><span className="label">Whissel Hub</span><h1 className="text-5xl">Sign <span className="hot">in</span></h1></div>
      {next && <><input type="hidden" name="next" value={next} /><p className="sm m-0">Sign in to the hub to connect Claude or Grok. Your password stays here: the app never sees it.</p></>}
      {state.error && <p role="alert" className="rounded-lg bg-red-bg px-3 py-2 text-sm text-red">{state.error}</p>}
      <label>Username or email<input name="username" required autoComplete="username" autoCapitalize="none" spellCheck={false} defaultValue={state.username} autoFocus maxLength={254} /></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password" maxLength={800} /></label>
      <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      <p className="sm">Forgot your password? Please ask a Whissel super admin to reset it.</p>
    </form>
  )
}
