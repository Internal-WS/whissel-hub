import type { ReactNode } from 'react'
// a page's heading row: an optional orange label above the title (as on the playbook), the title, and its buttons
export function PageHead({ title, children, note, label }: { title: ReactNode; children?: ReactNode; note?: ReactNode; label?: ReactNode }) {
  return (
    <>
      <div className="mb-6 flex min-h-[52px] flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">{label && <span className="label">{label}</span>}<h1>{title}</h1></div>
        {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
      </div>
      {note}
    </>
  )
}
