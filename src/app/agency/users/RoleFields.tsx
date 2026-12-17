'use client'
// Role choice plus what goes with it: QA steps (and, for a new login, the page access to start from) for the team,
// a client account for a client login.
import { useState } from 'react'

type Role = 'super_admin' | 'team' | 'client'
type Props = {
  roles: { key: Role; label: string; hint: string }[]
  initial: Role
  flags?: { firstReviewer: boolean; finalReviewer: boolean; marketingReviewer: boolean }
  clients?: { id: string; name: string }[] // given = ask which client a new client login is for
  presets?: { key: string; label: string; who: string }[] // given = ask which page access a new team member starts with
}

export function RoleFields({ roles, initial, flags, clients, presets }: Props) {
  const [role, setRole] = useState<Role>(initial)
  return (
    <>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-semibold">Role</legend>
        {roles.map((r) => (
          <label key={r.key} className="flex items-start gap-3 font-normal">
            <input type="radio" name="role" value={r.key} checked={role === r.key} onChange={() => setRole(r.key)} className="mt-1 w-auto min-h-0" />
            <span><b className="font-semibold">{r.label}</b><br /><span className="sm">{r.hint}</span></span>
          </label>
        ))}
      </fieldset>
      {role === 'team' && presets && (
        <label>Page access to start from
          <select name="preset" defaultValue="view">{presets.map((p) => <option key={p.key} value={p.key}>{p.label} ({p.who})</option>)}</select>
          <span className="sm font-normal">Change it page by page afterwards on Page access.</span>
        </label>
      )}
      {role !== 'client' ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-semibold">QA steps this person does</legend>
          <label className="flex items-center gap-3 font-normal"><input type="checkbox" name="firstReviewer" defaultChecked={flags?.firstReviewer} />SEO first reviewer (checklist, after the writer)</label>
          <label className="flex items-center gap-3 font-normal"><input type="checkbox" name="finalReviewer" defaultChecked={flags?.finalReviewer} />SEO final reviewer (before the client)</label>
          <label className="flex items-center gap-3 font-normal"><input type="checkbox" name="marketingReviewer" defaultChecked={flags?.marketingReviewer} />Marketing reviewer (checklist, before the client)</label>
        </fieldset>
      ) : clients ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Client account
            <select name="clientId" defaultValue=""><option value="">Choose later</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label>Access
            <select name="access" defaultValue="approver"><option value="approver">Can approve</option><option value="viewer">View only</option></select>
          </label>
        </div>
      ) : null}
    </>
  )
}
