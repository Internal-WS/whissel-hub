'use client'
// The Page access grid: pages down the side, team members across the top, one level per cell. "Start from" fills a
// person's column from a preset; nothing is saved until Save access.
import { useState } from 'react'
import Link from 'next/link'
import { Submit } from '@/components/Buttons'
import { savePageAccess } from '../actions'

type Level = 'none' | 'view' | 'edit' | 'signoff' | 'edit_signoff'
type Person = { id: string; name: string; full: boolean; qa: string; access: Partial<Record<string, Level>> }
type Page = { key: string; label: string; hint: string; levels: Level[] }
type Preset = { key: string; label: string; who: string; access: Partial<Record<string, Level>> }
const LABEL: Record<Level, string> = { none: 'No access', view: 'View', edit: 'Edit', signoff: 'Sign off', edit_signoff: 'Edit + sign off' }

export function AccessGrid({ people, pages, presets }: { people: Person[]; pages: Page[]; presets: Preset[] }) {
  const column = (access: Partial<Record<string, Level>>) => Object.fromEntries(pages.map((p) => [p.key, access[p.key] ?? 'none'])) as Record<string, Level>
  const [grid, setGrid] = useState(() => Object.fromEntries(people.filter((p) => !p.full).map((p) => [p.id, column(p.access)])))
  const set = (id: string, key: string, v: Level) => setGrid((g) => ({ ...g, [id]: { ...g[id], [key]: v } }))
  const fill = (id: string, preset: string) => { const p = presets.find((x) => x.key === preset); if (p) setGrid((g) => ({ ...g, [id]: column(p.access) })) }
  const changed = people.filter((p) => !p.full && pages.some((pg) => (p.access[pg.key] ?? 'none') !== grid[p.id][pg.key])).length

  return (
    <form action={savePageAccess}>
      <div className="panel overflow-x-auto p-1.5">
        <table className="table">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-panel">Page</th>
              {people.map((p) => (
                <th key={p.id} className="min-w-36 align-bottom normal-case tracking-normal">
                  <Link href={`/agency/users/${p.id}`} className="text-[13.5px] text-ink no-underline hover:underline">{p.name}</Link>
                  <span className="block font-normal">{p.full ? 'Super admin' : p.qa || 'No QA steps'}</span>
                  {!p.full && (
                    <select value="" onChange={(e) => fill(p.id, e.target.value)} aria-label={`Start ${p.name} from a preset`} className="mt-1.5 min-h-8 px-2 py-1 text-xs font-normal">
                      <option value="">Start from…</option>
                      {presets.map((x) => <option key={x.key} value={x.key}>{x.label} ({x.who})</option>)}
                    </select>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pages.map((pg) => (
              <tr key={pg.key}>
                <th scope="row" className="sticky left-0 z-10 max-w-72 min-w-56 bg-panel align-top text-[13.5px] font-semibold whitespace-normal normal-case tracking-normal text-ink">
                  {pg.label}<span className="mt-0.5 block text-xs font-normal text-muted">{pg.hint}</span>
                </th>
                {people.map((p) => (
                  <td key={p.id} className="align-top">
                    {p.full ? <span className="text-muted">Full</span> : (
                      <select name={`${p.id}:${pg.key}`} value={grid[p.id][pg.key]} onChange={(e) => set(p.id, pg.key, e.target.value as Level)}
                        aria-label={`${p.name}: ${pg.label}`} className={`min-h-9 px-2 py-1 text-[13px] ${grid[p.id][pg.key] === 'none' ? 'text-muted' : ''}`}>
                        {pg.levels.map((l) => <option key={l} value={l}>{LABEL[l]}</option>)}
                      </select>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Submit>Save access</Submit>
        {changed > 0 && <span className="sm text-amber">{changed} {changed === 1 ? 'person' : 'people'} changed, not saved yet</span>}
      </div>
    </form>
  )
}
