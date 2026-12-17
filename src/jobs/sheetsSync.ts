// Keeps the hub's SEO deliverables in step with the Google Sheets (see sheets.ts for how the sheets are read).
// Used by `pnpm sheets:import` and, while SHEETS_SYNC=on, by the nightly run.
// - New rows in the sheets are added.
// - Rows already imported follow the sheet, unless someone edited them in the hub since the last sync
//   (updated_at after imported_at): then only empty fields are filled, and nothing the hub has is overwritten.
// - Status follows the sheet until someone changes it in the hub (a status_log entry not made by the sync).
//   Status changes made by the sync are written to status_log with via 'sheets', so they show in the history.
// - Rows it adds and fields it changes are written to each deliverable's History (item_events) as by "Google Sheets".
// - Rows removed from a sheet are left in the hub.
import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { clients, contentItems, statusLog } from '../db/schema'
import { db, chunks } from './common'
import { changedFields, logEvents, type ItemEvent } from '../lib/events'
import { clientSheets, matchClient, readClientSheet, type Row } from './sheets'

const LIVE = ['published', 'optimized']
const DETAILS = ['kind', 'period', 'category', 'keyword', 'title', 'docUrl', 'liveUrl', 'indexStatus', 'refreshStatus'] as const
const GMB_DETAILS = ['cta', 'linkedUrl', 'slot', 'body'] as const // only GMB posts carry these

export type SyncResult = { added: number; updated: number; statusChanged: number; keptHubEdits: number; skipped: string[] }

export async function syncSheets(opts: { write: boolean; only?: string; log?: (line: string) => void }): Promise<SyncResult> {
  const log = opts.log ?? (() => {})
  const list = await db.select().from(clients)
  const res: SyncResult = { added: 0, updated: 0, statusChanged: 0, keptHubEdits: 0, skipped: [] }
  for (const s of await clientSheets()) {
    const c = matchClient(s.name, list)
    if (opts.only && c?.slug !== opts.only) continue
    if (!c) { res.skipped.push(s.name); log(`\n${s.name}: no matching client in the hub, skipped`); continue }
    const { rows, skipped } = await readClientSheet(s.id)
    const existing = await db.select().from(contentItems).where(and(eq(contentItems.clientId, c.id), isNotNull(contentItems.importKey)))
    const byKey = new Map(existing.map((e) => [e.importKey!, e]))
    // deliverables whose status someone changed in the hub
    const hubMoved = new Set((existing.length ? await db.selectDistinct({ id: statusLog.itemId }).from(statusLog)
      .where(and(inArray(statusLog.itemId, existing.map((e) => e.id)), ne(statusLog.via, 'sheets'))) : []).map((t) => t.id))

    // A row's key comes from its tab and cells, so renaming a tab, filling in a keyword or changing "Month 1" to a date
    // gives an old row a new key. Before calling a row new, match it to an imported deliverable no row claimed this run,
    // with the same type and title (then the same keyword, for rows that gained a title column), same month first,
    // and move that one to the new key instead of adding a copy.
    const rekeyed = new Set<string>()
    const claimed = new Set(rows.flatMap((r) => byKey.get(r.key)?.id ?? []))
    const orphans = existing.filter((e) => !claimed.has(e.id))
    for (const field of ['title', 'keyword'] as const) {
      for (const r of rows) {
        const label = r[field] && same(r[field])
        if (byKey.has(r.key) || !label) continue
        const pool = orphans.filter((e) => !rekeyed.has(e.id) && e.kind === r.kind && e[field] && same(e[field]) === label)
        if (!pool.length) continue
        const it = pool.find((e) => e.period === r.period && (r.slot == null || e.slot === r.slot)) ?? pool[0]
        byKey.set(r.key, it); rekeyed.add(it.id)
      }
    }

    report(log, c.name, rows, skipped, byKey)
    const fresh = rows.filter((r) => !byKey.has(r.key))
    res.added += fresh.length
    if (!opts.write) { res.updated += rows.length - fresh.length; continue }

    const now = new Date()
    await db.transaction(async (tx) => {
      const events: ItemEvent[] = []
      for (const part of chunks(fresh, 500)) {
        const made = await tx.insert(contentItems).values(part.map((r) => ({ clientId: c.id, importKey: r.key, ...fields(r), status: r.status, importedAt: now, updatedAt: now }))).returning({ id: contentItems.id })
        events.push(...made.map((m) => ({ itemId: m.id, type: 'created', byName: 'Google Sheets', createdAt: now })))
      }
      for (const r of rows) {
        const it = byKey.get(r.key)
        if (!it) continue
        const want = fields(r), edited = !it.importedAt || it.updatedAt > it.importedAt
        if (edited) res.keptHubEdits++
        // edited in the hub: only fill what's empty there
        const set: Partial<typeof contentItems.$inferInsert> = rekeyed.has(it.id) ? { importKey: r.key } : {}
        for (const f of [...DETAILS, ...(r.kind === 'gbp' ? GMB_DETAILS : [])] as (keyof typeof want)[]) {
          const v = want[f] as string | number | null, cur = it[f as keyof typeof it]
          if (v === cur) continue
          if (!edited || (v != null && (cur == null || (f === 'indexStatus' && cur === 'unknown')))) Object.assign(set, { [f]: v })
        }
        const moveStatus = !hubMoved.has(it.id) && r.status !== it.status
        if (moveStatus) {
          await tx.insert(statusLog).values({ itemId: it.id, fromStatus: it.status, toStatus: r.status, fromPublishedAt: it.publishedAt, fromPublishDate: it.publishDate, fromLiveUrl: it.liveUrl, via: 'sheets' })
          Object.assign(set, { status: r.status, publishedAt: LIVE.includes(r.status) ? it.publishedAt ?? want.publishedAt : null })
          res.statusChanged++
        }
        if (Object.keys(set).length) res.updated++
        const changed = changedFields(it.kind, it, set)
        if (changed.length) events.push({ itemId: it.id, type: 'edited', fields: changed, byName: 'Google Sheets', createdAt: now })
        // unedited: stamp it synced, so a later hub edit can be told apart. Edited: leave both times alone,
        // or the next run would take it for unedited and overwrite the hub's changes.
        if (!edited) await tx.update(contentItems).set({ ...set, importedAt: now, updatedAt: now }).where(eq(contentItems.id, it.id))
        else if (Object.keys(set).length) await tx.update(contentItems).set(set).where(eq(contentItems.id, it.id))
      }
      await logEvents(tx, events)
    })
  }
  return res
}

// titles compared without case, punctuation or extra spaces
const same = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const fields = (r: Row) => ({
  kind: r.kind, period: r.period, category: r.category, keyword: r.keyword, title: r.title, docUrl: r.docUrl, liveUrl: r.liveUrl, indexStatus: r.indexStatus, refreshStatus: r.refreshStatus,
  ...(r.kind === 'gbp' ? { cta: r.cta ?? null, linkedUrl: r.linkedUrl ?? null, slot: r.slot ?? null, body: r.body ?? null } : {}),
  publishedAt: LIVE.includes(r.status) && r.period ? new Date(`${r.period}T12:00:00-05:00`) : null,
})

function report(log: (l: string) => void, name: string, rows: Row[], skipped: string[], byKey: Map<string, unknown>) {
  log(`\n${name}: ${rows.length} deliverables (${rows.filter((r) => !byKey.has(r.key)).length} new)`)
  for (const k of [...new Set(rows.map((r) => r.kind))]) {
    const mine = rows.filter((r) => r.kind === k), dates = mine.map((r) => r.period).filter(Boolean).sort()
    const by = Object.entries(mine.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {})).map(([s, n]) => `${s} ${n}`).join(', ')
    const undated = mine.filter((r) => !r.period).length
    log(`  ${k.padEnd(11)} ${String(mine.length).padStart(4)}  ${dates[0]?.slice(0, 7) ?? '?'} → ${dates.at(-1)?.slice(0, 7) ?? '?'}  ${by}${undated ? `  (${undated} without a month)` : ''}`)
  }
  const odd = [...new Set(rows.filter((r) => r.rawStatus && r.status === 'planned' && !/^to.?do$/i.test(r.rawStatus)).map((r) => r.rawStatus))]
  if (odd.length) log(`  unrecognised statuses (treated as Planned): ${odd.join(', ')}`)
  log(`  tabs not read: ${skipped.join(', ') || 'none'}`)
}
