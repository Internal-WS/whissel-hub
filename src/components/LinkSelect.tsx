'use client'
import { useRouter } from 'next/navigation'

// a dropdown that goes straight to the address of the option picked (the month picker, the reporting period)
export function LinkSelect({ current, options, label, className = 'mlabel' }: { current: string; options: { value: string; label: string; href: string }[]; label: string; className?: string }) {
  const router = useRouter()
  return (
    <select aria-label={label} value={current} onChange={(e) => { const o = options.find((x) => x.value === e.target.value); if (o) router.push(o.href) }} className={className}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}
