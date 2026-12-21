'use client'
import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'

// keeps one <details> open at a time: the one named by ?q=… (or #…) after saving a part, else `first` (the first
// part not finished). The others close, and it scrolls to the opened one after a save. `stamp` changes after each
// save, so it runs again after a server action's redirect
export function OpenFromHash({ prefix, stamp, first }: { prefix: string; stamp?: string; first?: string }) {
  const q = useSearchParams().get('q')
  useEffect(() => {
    const open = (scroll: boolean) => {
      const named = q ? `${prefix}${q}` : decodeURIComponent(location.hash.slice(1))
      const id = named.startsWith(prefix) ? named : first ? `${prefix}${first}` : ''
      if (!id) return
      document.querySelectorAll<HTMLDetailsElement>(`details[id^="${prefix}"]`).forEach((el) => { el.open = el.id === id })
      const el = document.getElementById(id)
      if (scroll && el && named.startsWith(prefix)) el.scrollIntoView({ block: 'start' })
    }
    const t = setTimeout(() => open(true), 50)
    const onHash = () => open(true)
    window.addEventListener('hashchange', onHash)
    return () => { clearTimeout(t); window.removeEventListener('hashchange', onHash) }
  }, [prefix, stamp, q, first])
  return null
}
