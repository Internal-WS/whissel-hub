'use client'
import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

// shows ?ok=… or ?err=… left by a form, then removes it from the address (keeping any #section)
export function Toast() {
  const params = useSearchParams(), router = useRouter(), path = usePathname()
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null)
  useEffect(() => {
    const ok = params.get('ok'), err = params.get('err')
    if (!ok && !err) return
    setMsg({ text: (ok || err)!, bad: !!err })
    const rest = new URLSearchParams(params); rest.delete('ok'); rest.delete('err')
    router.replace(`${path}${rest.size ? `?${rest}` : ''}${window.location.hash}`, { scroll: false })
    const t = setTimeout(() => setMsg(null), 4000)
    return () => clearTimeout(t)
  }, [params, path, router])
  if (!msg) return null
  return <div role="status" className={`fixed right-6 bottom-6 z-50 rounded-lg px-4 py-3 text-sm font-semibold shadow-xl ${msg.bad ? 'bg-red-bg text-red' : 'bg-panel-2 text-ink ring-1 ring-orange'}`}>{msg.text}</div>
}
