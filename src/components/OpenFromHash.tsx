'use client'
import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'

// opens the <details> named by ?q=… (or #…) after saving a part, and scrolls to it. `stamp` changes after each save,
// so it runs again after a server action's redirect
export function OpenFromHash({ prefix, stamp }: { prefix: string; stamp?: string }) {
  const q = useSearchParams().get('q')
  useEffect(() => {
    const open = () => {
      const id = q ? `${prefix}${q}` : decodeURIComponent(location.hash.slice(1))
      if (!id.startsWith(prefix)) return
      const el = document.getElementById(id)
      if (el instanceof HTMLDetailsElement) { el.open = true; el.scrollIntoView({ block: 'start' }) }
    }
    const t = setTimeout(open, 50)
    window.addEventListener('hashchange', open)
    return () => { clearTimeout(t); window.removeEventListener('hashchange', open) }
  }, [prefix, stamp, q])
  return null
}
