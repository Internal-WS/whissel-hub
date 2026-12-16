'use client'
import { useActionState } from 'react'
import { MIN_PASSWORD, MAX_PASSWORD } from '@/lib/loginRules'
import { changePassword, type PasswordState } from './actions'

export function PasswordForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {})
  return (
    <form action={action} className="grid gap-4">
      {/* lets password managers save the new password under the right username */}
      <input type="text" name="username" value={username} autoComplete="username" readOnly hidden />
      {state.error && <p role="alert" className="note-bad m-0">{state.error}</p>}
      <label>Current password<input name="current" type="password" required autoComplete="current-password" maxLength={800} /></label>
      <label>New password<input name="next" type="password" required minLength={MIN_PASSWORD} maxLength={MAX_PASSWORD} autoComplete="new-password" /></label>
      <label>New password again<input name="again" type="password" required minLength={MIN_PASSWORD} maxLength={MAX_PASSWORD} autoComplete="new-password" /></label>
      <p className="sm m-0">At least {MIN_PASSWORD} characters. A few unrelated words make a strong password that’s easy to type. Don’t use your name, username or a password you use elsewhere.</p>
      <div><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Change password'}</button></div>
    </form>
  )
}
