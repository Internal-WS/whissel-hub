// The `files` table: one row for every stored file (see src/lib/storage.ts for where the bytes live), and the kinds of
// attachment a deliverable can have. Plain Node only (no Next.js): the nightly job and the scripts use it too.
import { createHash } from 'node:crypto'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '../db/schema'
import type { FilePurpose } from '../db/schema'
import { storage } from './storage'

export type Db = PostgresJsDatabase<typeof schema>
export type NewFile = {
  key: string; body: Buffer; contentType: string; purpose: FilePurpose
  clientId?: string | null; uploadedBy?: string | null; originalName?: string | null
}

// store the bytes, then record them; returns the files row's id (the same row if that key was stored before)
export async function putFile(db: Db, f: NewFile): Promise<string> {
  await storage().put(f.key, f.body, f.contentType)
  const meta = { contentType: f.contentType, sizeBytes: f.body.length, sha256: createHash('sha256').update(f.body).digest('hex') }
  const [row] = await db.insert(schema.files)
    .values({ storageKey: f.key, purpose: f.purpose, ...meta, originalName: f.originalName ?? null, clientId: f.clientId ?? null, uploadedBy: f.uploadedBy ?? null })
    .onConflictDoUpdate({ target: schema.files.storageKey, set: meta })
    .returning({ id: schema.files.id })
  return row.id
}

// ── attachments: documents, spreadsheets, designs, video. Images show in the page; everything else downloads.
export const MAX_ATTACHMENT = 25 * 1024 * 1024
export const ATTACHMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', rtf: 'application/rtf', txt: 'text/plain',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic',
  psd: 'image/vnd.adobe.photoshop', ai: 'application/postscript', eps: 'application/postscript',
  mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', zip: 'application/zip',
}
export const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']) // shown in the browser; the rest download
export const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES).map((e) => `.${e}`).join(',')
export const extOf = (name: string) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? '').toLowerCase()
export const safeName = (name: string) => name.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').slice(0, 180) || 'file'
