// A deliverable's History events (item_events in src/db/schema.ts): added, edited (which fields), team notes, images,
// files, the live URL. Status moves, QA reviews and client decisions have their own tables; the History page merges them.
// Plain module (no server-only): the hub, scripts and the nightly jobs write events through it. Team only, never in the portal.
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'
import { itemEvents } from '../db/schema'

type Db = Pick<PostgresJsDatabase<typeof schema>, 'insert'>
export type ItemEvent = typeof itemEvents.$inferInsert

export async function logEvents(db: Db, rows: ItemEvent[]) {
  for (let n = 0; n < rows.length; n += 500) await db.insert(itemEvents).values(rows.slice(n, n + 500))
}
export const logEvent = (db: Db, e: ItemEvent) => logEvents(db, [e])

// field names as the edit form shows them for each type
const BASE: Record<string, string> = {
  kind: 'Type', keyword: 'Keyword', intent: 'Intent', title: 'Title', h1: 'H1', category: 'Category', period: 'Month', slot: 'Post number', body: 'Brief', cta: 'Button',
  content: 'Article', metaTitle: 'Meta title', metaDescription: 'Meta description', urlSlug: 'URL slug', linkedUrl: 'Linked page', docUrl: 'Doc link',
  liveUrl: 'Live URL', refreshStatus: 'Page refresh', indexStatus: 'Indexing', publishDate: 'Publish date',
}
const BY_KIND: Record<string, Record<string, string>> = {
  gbp: { body: 'Post copy', category: 'Post type', liveUrl: 'Live post link' },
  location: { keyword: 'Area' },
  landing: { keyword: 'Campaign', docUrl: 'Design or copy doc' },
  ad: { keyword: 'Ad name', title: 'Headline', body: 'Ad text', metaDescription: 'Description', category: 'Platform', linkedUrl: 'Landing page', docUrl: 'Creative files', liveUrl: 'Live ad link' },
  video: { keyword: 'Video name', content: 'Script', metaDescription: 'Caption', category: 'Platform', docUrl: 'Video file', liveUrl: 'Live link' },
  graphic: { keyword: 'Graphic name', title: 'Text on the graphic', category: 'Used for', cta: 'Size', docUrl: 'Design file', liveUrl: 'Live link' },
}
export const fieldLabel = (kind: string, field: string) => BY_KIND[kind]?.[field] ?? BASE[field] ?? field

const norm = (v: unknown) => (v == null || v === '' ? '' : v instanceof Date ? v.toISOString() : String(v))
// the fields an edit changed, by label ("Title", "Article"); fields the edit didn't send (undefined) are left out
export function changedFields(kind: string, before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.keys(after).filter((f) => f in BASE && after[f] !== undefined && norm(after[f]) !== norm(before[f])).map((f) => fieldLabel(kind, f))
}
