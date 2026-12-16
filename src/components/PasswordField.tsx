'use client'
// A password box for setting someone's password: "Make one" fills in a random one (made in the browser) and shows it,
// so it can be copied and passed on.
import { useId, useState } from 'react'
import { makePassword, MIN_PASSWORD, MAX_PASSWORD } from '@/lib/loginRules'

export function PasswordField({ name = 'password', label = 'Password', hint = true, required = true }: { name?: string; label?: string; hint?: boolean; required?: boolean }) {
  const id = useId()
  const [value, setValue] = useState('')
  const [show, setShow] = useState(false)
  const [copied, setCopied] = useState(false)
  const make = () => { setValue(makePassword((n) => crypto.getRandomValues(new Uint8Array(n)))); setShow(true); setCopied(false) }
  const copy = async () => { await navigator.clipboard.writeText(value).catch(() => {}); setCopied(true) }
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id}>{label}</label>
      <div className="flex flex-wrap gap-2">
        <input id={id} name={name} type={show ? 'text' : 'password'} value={value} onChange={(e) => { setValue(e.target.value); setCopied(false) }} required={required}
          minLength={MIN_PASSWORD} maxLength={MAX_PASSWORD} autoComplete="new-password" spellCheck={false} autoCapitalize="none" className="min-w-0 flex-1 font-mono" />
        <button type="button" className="btn btn-sm" onClick={make}>Make one</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
        {value && <button type="button" className="btn btn-sm btn-ghost" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>}
      </div>
      {hint && <span className="sm">At least {MIN_PASSWORD} characters, not a common password, and not their name or username.</span>}
    </div>
  )
}
