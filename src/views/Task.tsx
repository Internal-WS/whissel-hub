import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { tasks, clients, contentItems } from '@/db/schema'
import { team } from '@/lib/seoData'
import { itemName, itemHref, personName, when } from '@/lib/seo'
import { TaskForm } from '@/components/TaskForm'
import { Submit } from '@/components/Buttons'
import { updateTask, deleteTask } from '@/actions/work'
import { requireSuperAdminPage } from '@/lib/perm'
import { hiddenIds, notHidden } from '@/lib/hidden'

export async function TaskPage({ id, base }: { id: string; base: string }) {
  await requireSuperAdminPage()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [t] = await db.select().from(tasks).where(eq(tasks.id, id))
  if (!t) notFound()
  const [people, cl, [item]] = await Promise.all([team(), db.select({ id: clients.id, name: clients.name }).from(clients).where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()))).orderBy(clients.name),
    t.itemId ? db.select().from(contentItems).where(eq(contentItems.id, t.itemId)) : Promise.resolve([])])
  const by = people.find((p) => p.id === t.createdBy)
  return (
    <div className="max-w-3xl">
      <div className="crumbs"><Link href={base} className="no-underline">Tasks</Link></div>
      <h1>{t.title}</h1>
      <p className="sm mt-2 mb-5">Added {when(t.createdAt)}{by ? ` by ${personName(by)}` : ''}{t.doneAt ? ` · Done ${when(t.doneAt)}` : ''}</p>
      <div className="panel"><TaskForm mode="edit" action={updateTask.bind(null, id, base)} t={t} people={people} clients={cl} item={item ? { id: item.id, name: itemName(item), href: itemHref(item) } : null} back={base} /></div>
      <details className="mt-5"><summary className="sm cursor-pointer">Delete this task</summary><form action={deleteTask.bind(null, id, base)} className="mt-2"><Submit className="btn btn-sm btn-danger" confirm="Delete this task? This can’t be undone.">Delete task</Submit></form></details>
    </div>
  )
}
