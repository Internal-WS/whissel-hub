'use client'
// The live "N of M selected" line in My work → Planning's pop-up: counts the ticked boxes of one form as they change.
// The form itself is server-rendered and posts to a server action; this only reads its checkboxes.
import { useEffect, useState } from 'react'

export function PickCount({ form, need }: { form: string; need: number }) {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    const f = document.getElementById(form) as HTMLFormElement | null
    if (!f) return
    const count = () => setN(f.querySelectorAll('input[type=checkbox][name=pick]:checked').length)
    count()
    f.addEventListener('change', count)
    return () => f.removeEventListener('change', count)
  }, [form])
  if (n === null) return <span className="pill">{need} needed</span>
  return <span className={`pill ${n >= need ? 'pill-green' : 'pill-amber'}`} aria-live="polite">{n} of {need} selected</span>
}
