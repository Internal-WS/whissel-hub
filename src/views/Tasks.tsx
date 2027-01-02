import Link from 'next/link'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { tasks, clients, contentItems } from '@/db/schema'
import { requireSuperAdminPage } from '@/lib/perm'
import { team } from '@/lib/seoData'
import { itemName, itemHref, personName } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { TaskForm } from '@/components/TaskForm'
import { DueChip } from '@/components/Due'
import { AutoSubmit, Submit } from '@/components/Buttons'
import { createTask, moveTask } from '@/actions/work'
import { hiddenIds, notHidden } from '@/lib/hidden'

const COLS = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']] as const

// the team's task board (shared by both hubs; base is /seo/tasks or /marketing/tasks)
export async function TaskBoard({ base, sp }: { base: string; sp: { who?: string; c?: string; new?: string; item?: string } }) {
  const me = await requireSuperAdminPage()
  const who = sp.who || 'mine', cslug = sp.c || ''
  const [people, cl, all] = await Promise.all([team(), db.select({ id: clients.id, slug: clients.slug, name: clients.name }).from(clients).where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()))).orderBy(clients.name), db.select().from(tasks).orderBy(asc(tasks.createdAt))])
  const client = cl.find((c) => c.slug === cslug)
  const item = sp.item && /^[0-9a-f-]{36}$/i.test(sp.item) ? (await db.select().from(contentItems).where(eq(contentItems.id, sp.item)))[0] : null
  const list = all.filter((t) => (who === 'all' ? true : who === 'none' ? !t.assigneeId : t.assigneeId === (who === 'mine' ? me.id : who)) && (!client || t.clientId === client.id))
  const itemIds = [...new Set(list.map((t) => t.itemId).filter(Boolean))] as string[]
  const items = itemIds.length ? await db.select({ id: contentItems.id, kind: contentItems.kind, slot: contentItems.slot, period: contentItems.period, keyword: contentItems.keyword, title: contentItems.title }).from(contentItems).where(inArray(contentItems.id, itemIds)) : []
  const link = (w: string, c = cslug) => { const p = new URLSearchParams(); if (w !== 'mine') p.set('who', w); if (c) p.set('c', c); return `${base}${p.size ? `?${p}` : ''}` }
  const here = link(who), pmap = new Map(people.map((p) => [p.id, p])), cmap = new Map(cl.map((c) => [c.id, c]))
  const tabs: [string, string][] = [['mine', 'Mine'], ['all', 'Everyone'], ...people.filter((p) => p.id !== me.id).map((p) => [p.id, personName(p)] as [string, string]), ['none', 'Unassigned']]
  return (
    <>
      <PageHead title="Tasks">
        <nav className="chips" aria-label="Whose tasks">{tabs.map(([k, l]) => <Link key={k} href={link(k)} aria-current={who === k ? 'page' : undefined}>{l}</Link>)}</nav>
        <form method="get">{who !== 'mine' && <input type="hidden" name="who" value={who} />}<AutoSubmit><select name="c" defaultValue={cslug} aria-label="Client" className="w-auto"><option value="">All clients</option>{cl.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</select></AutoSubmit></form>
      </PageHead>
      <details className="panel mb-5" open={sp.new === '1'}>
        <summary className="cursor-pointer font-semibold text-orange-soft">+ New task</summary>
        <div className="mt-4"><TaskForm mode="new" action={createTask.bind(null, item ? itemHref(item) : here)} people={people} clients={cl}
          item={item ? { id: item.id, name: itemName(item), href: itemHref(item) } : null}
          t={{ assigneeId: who === 'mine' ? me.id : !['all', 'none'].includes(who) ? who : '', clientId: item?.clientId ?? client?.id ?? '' }} /></div>
      </details>
      <Columns list={list} items={items} pmap={pmap} cmap={cmap} base={base} here={here} />
    </>
  )
}

type Task = typeof tasks.$inferSelect
type Item = { id: string; kind: string; slot: number | null; period: string | null; keyword: string | null; title: string | null }

// the three columns (the task board, and compact at the bottom of My work: no notes, the first 6 open and the last 5 done)
function Columns({ list, items, pmap, cmap, base, here, compact }: { compact?: boolean; list: Task[]; items: Item[]; pmap: Map<string, Awaited<ReturnType<typeof team>>[number]>; cmap: Map<string, { name: string }>; base: string; here: string }) {
  return (
    <div className="board">
      {COLS.map(([k, l], n) => {
        const col = list.filter((t) => t.status === k).sort((a, b) => k === 'done' ? String(b.doneAt ?? b.updatedAt).localeCompare(String(a.doneAt ?? a.updatedAt)) : (a.due || '9999').localeCompare(b.due || '9999'))
        const shown = k === 'done' ? col.slice(0, compact ? 5 : 15) : compact ? col.slice(0, 6) : col
        return (
          <section key={k} className="col" aria-label={l}>
            <div className="mb-3 flex items-center justify-between px-1"><b className="text-[13px] font-semibold text-muted">{l}</b><span className="pill">{col.length}</span></div>
            {shown.map((t) => { const p = pmap.get(t.assigneeId ?? ''), c = cmap.get(t.clientId ?? ''), it = items.find((x) => x.id === t.itemId), prev = COLS[n - 1], next = COLS[n + 1]
              return (
                <article key={t.id} className="tcard">
                  <div className="flex items-start justify-between gap-2"><Link href={`${base}/${t.id}`} className="font-semibold no-underline hover:underline">{t.title}</Link>{c && <span className="pill flex-none">{c.name}</span>}</div>
                  {it && <Link href={itemHref(it)} className="text-xs text-orange-soft no-underline">{itemName(it)}</Link>}
                  {t.notes && !compact && <p className="text-[13px] text-muted">{t.notes.length > 110 ? t.notes.slice(0, 110) + '…' : t.notes}</p>}
                  <div className="flex items-center gap-2 text-xs">
                    <span className="flex items-center gap-1.5">{p ? <><span className="grid size-5 place-items-center rounded-full bg-orange-bg text-[10px] font-bold text-orange-soft">{personName(p)[0]?.toUpperCase()}</span>{personName(p)}</> : <span className="text-muted">Unassigned</span>}</span>
                    <DueChip due={t.due} status={t.status} />
                    <span className="ml-auto flex gap-1">
                      {prev && <form action={moveTask.bind(null, t.id, prev[0], here)}><Submit className="btn btn-sm btn-ghost min-h-7 px-2">←<span className="sr-only">Move to {prev[1]}</span></Submit></form>}
                      {next && <form action={moveTask.bind(null, t.id, next[0], here)}><Submit className="btn btn-sm btn-ghost min-h-7 px-2">→<span className="sr-only">Move to {next[1]}</span></Submit></form>}
                    </span>
                  </div>
                </article>
              ) })}
            {!shown.length && <p className="sm px-1 py-4">{k === 'done' ? 'Finished tasks land here.' : 'Nothing here.'}</p>}
            {col.length > shown.length && (compact ? <Link href={base} className="sm block px-1 text-orange-soft no-underline hover:underline">{col.length - shown.length} more on the task board →</Link> : <p className="sm px-1">Showing the latest {shown.length} of {col.length}.</p>)}
          </section>
        )
      })}
    </div>
  )
}

// My work's task board: a super admin's own open tasks and the latest done, moved from there (super admins only)
export async function MyTasks({ meId }: { meId: string }) {
  const [people, cl, list] = await Promise.all([team(), db.select({ id: clients.id, name: clients.name }).from(clients), db.select().from(tasks).where(eq(tasks.assigneeId, meId)).orderBy(asc(tasks.createdAt))])
  const itemIds = [...new Set(list.map((t) => t.itemId).filter(Boolean))] as string[]
  const items = itemIds.length ? await db.select({ id: contentItems.id, kind: contentItems.kind, slot: contentItems.slot, period: contentItems.period, keyword: contentItems.keyword, title: contentItems.title }).from(contentItems).where(inArray(contentItems.id, itemIds)) : []
  return <Columns list={list} items={items} pmap={new Map(people.map((p) => [p.id, p]))} cmap={new Map(cl.map((c) => [c.id, c]))} base="/seo/tasks" here="/seo/work" compact />
}
