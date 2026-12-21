'use client'
import { usePathname } from 'next/navigation'
import { PATH_KIND } from '@/lib/seo'

// shows its children only on a client's deliverables pages (`segments`) and the per-type lists
export function SubNavOnly({ base, segments, children }: { base: string; segments: string[]; children: React.ReactNode }) {
  const rest = usePathname().slice(base.length + 1).split('/')
  return segments.includes(rest[0]) || (rest[0] in PATH_KIND && rest.length === 1) ? children : null
}
