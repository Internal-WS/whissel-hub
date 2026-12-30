// "Import from Google Drive" on a client's Images tab (super admins): copies the photos in a Drive folder, and its
// subfolders, into the client's image library, saved exactly like an upload (src/lib/library.ts: checked, shrunk to
// WebP, a preview, a `files` row). Runs in the hub's own server, one photo at a time, in the background; the page
// shows its progress. Uses the hub's Google sign-in (GOOGLE_REFRESH_TOKEN), which needs Drive read-only access
// (`pnpm google:token` asks for it). Each photo is tagged with the names of the subfolders it was in, and remembered
// by its Drive checksum (library_images.source_ref), so running it again, or the same photo in two subfolders, never
// makes a second copy, and a photo the team deleted isn't brought back. iPhone photos (HEIC) and other types the
// library can't read come in as Google's own JPEG copy, up to 2000px (the library's own size).
import 'server-only'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { libraryImages, libraryImageTags } from '@/db/schema'
import { hasOAuth, oauthToken } from '@/jobs/google'
import { ImageError, MAX_BYTES, libraryTagId, saveLibraryFile } from './library'

const API = 'https://www.googleapis.com/drive/v3'
const MAX_FILES = 3000, MAX_FOLDERS = 300
const READABLE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] // the library reads these itself
const SKIP_TAGS = /^(new folder|photos?|images?|pictures?|pics?|untitled folder)$/i

type DriveFile = { id: string; name: string; mimeType: string; md5Checksum?: string; size?: string; thumbnailLink?: string }
type Found = DriveFile & { path: string[] }
export type DriveRun = {
  folder: string; startedAt: number; finishedAt: number | null
  found: number; done: number; added: number; skipped: number; failed: { name: string; why: string }[]; error: string | null
}

const runs: Map<string, DriveRun> = ((globalThis as unknown as { driveRuns?: Map<string, DriveRun> }).driveRuns ??= new Map())
export const driveRun = (clientId: string) => runs.get(clientId) ?? null

// the folder's id from a link (…/folders/<id>, ?id=<id>) or the id itself
export function folderIdOf(link: string) {
  const s = link.trim()
  const m = /\/folders\/([\w-]{10,})/.exec(s) ?? /[?&]id=([\w-]{10,})/.exec(s) ?? /^([\w-]{10,})$/.exec(s)
  return m?.[1] ?? null
}

class DriveError extends Error {}
async function drive<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) })
  if (r.ok) return (await r.json()) as T
  const text = await r.text().catch(() => '')
  if (r.status === 403 && /insufficient|scope/i.test(text)) throw new DriveError('The hub’s Google sign-in can’t read Google Drive yet. Run pnpm google:token again (it now asks for Drive) and put the new GOOGLE_REFRESH_TOKEN in the server’s settings.')
  if (r.status === 404) throw new DriveError('notfound')
  let msg = text
  try { msg = JSON.parse(text).error?.message ?? text } catch { /* not JSON */ }
  throw new DriveError(`Google Drive said ${r.status}: ${String(msg).replace(/\s+/g, ' ').slice(0, 200)}`)
}
const q = (o: Record<string, string>) => new URLSearchParams({ supportsAllDrives: 'true', ...o }).toString()

// every image under the folder, with the subfolder names it's in
async function listImages(token: string, root: string) {
  const out: Found[] = [], queue: { id: string; path: string[] }[] = [{ id: root, path: [] }], seen = new Set<string>()
  while (queue.length && out.length < MAX_FILES && seen.size < MAX_FOLDERS) {
    const { id, path } = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    let pageToken: string | undefined
    do {
      const page = await drive<{ files: DriveFile[]; nextPageToken?: string }>(token, `/files?${q({
        q: `'${id}' in parents and trashed = false`, pageSize: '1000', includeItemsFromAllDrives: 'true',
        fields: 'nextPageToken, files(id, name, mimeType, md5Checksum, size, thumbnailLink)', ...(pageToken ? { pageToken } : {}),
      })}`)
      for (const f of page.files) {
        if (f.mimeType === 'application/vnd.google-apps.folder') queue.push({ id: f.id, path: [...path, f.name] })
        else if (f.mimeType.startsWith('image/') && f.mimeType !== 'image/svg+xml') out.push({ ...f, path })
      }
      pageToken = page.nextPageToken
    } while (pageToken && out.length < MAX_FILES)
  }
  return out.slice(0, MAX_FILES)
}

async function download(token: string, f: Found): Promise<Buffer> {
  const direct = READABLE.includes(f.mimeType) && Number(f.size ?? 0) <= MAX_BYTES
  let url: string
  if (direct) url = `${API}/files/${f.id}?${q({ alt: 'media' })}`
  else if (f.thumbnailLink) url = f.thumbnailLink.replace(/=s\d+$/, '') + '=s2000' // Google's JPEG copy
  else throw new ImageError('Google has no copy of it the hub can read')
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(120_000) }) // private files' copies need it too
  if (!r.ok) throw new ImageError(`couldn’t download it (${r.status})`)
  return Buffer.from(await r.arrayBuffer())
}

async function tagAll(clientId: string, imageId: string, path: string[]) {
  const names = [...new Set(path.map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => p && !SKIP_TAGS.test(p)))]
  for (const n of names) await db.insert(libraryImageTags).values({ imageId, tagId: await libraryTagId(db, clientId, n) }).onConflictDoNothing()
}

async function run(clientId: string, folderId: string, byUserId: string, r: DriveRun) {
  try {
    if (!hasOAuth()) throw new DriveError('The hub has no Google sign-in (GOOGLE_REFRESH_TOKEN) on this server.')
    const token = await oauthToken()
    const who = await drive<{ user?: { emailAddress?: string } }>(token, '/about?fields=user(emailAddress)').then((a) => a.user?.emailAddress ?? 'the hub’s Google account')
    const root = await drive<DriveFile>(token, `/files/${folderId}?${q({ fields: 'id, name, mimeType' })}`).catch((e) => {
      throw e instanceof DriveError && e.message === 'notfound' ? new DriveError(`The hub can’t open that folder. Share it with ${who} (Viewer is enough) and try again.`) : e
    })
    if (root.mimeType !== 'application/vnd.google-apps.folder') throw new DriveError('That link is a file, not a folder.')
    r.folder = root.name
    const files = await listImages(token, folderId)
    r.found = files.length
    for (const f of files) {
      const ref = `drive:${f.md5Checksum ?? f.id}`
      try {
        const [have] = await db.select({ id: libraryImages.id, archivedAt: libraryImages.archivedAt }).from(libraryImages)
          .where(and(eq(libraryImages.clientId, clientId), eq(libraryImages.sourceRef, ref))).limit(1)
        if (have) {
          if (!have.archivedAt) await tagAll(clientId, have.id, f.path) // already here: just add this folder's tags
          r.skipped++
        } else {
          const bytes = await download(await oauthToken(), f)
          const name = f.name.replace(/[\\/]/g, '_').slice(0, 200)
          const saved = await saveLibraryFile(db, clientId, bytes, { uploadedBy: byUserId, originalName: name })
          const [img] = await db.insert(libraryImages).values({ clientId, ...saved, originalName: name, uploadedBy: byUserId, sourceRef: ref })
            .onConflictDoNothing().returning({ id: libraryImages.id })
          if (img) { await tagAll(clientId, img.id, f.path); r.added++ } else r.skipped++
        }
      } catch (e) {
        r.failed.push({ name: f.name, why: e instanceof ImageError ? e.message : e instanceof Error ? e.message.slice(0, 200) : 'couldn’t be saved' })
      }
      r.done++
    }
  } catch (e) {
    r.error = e instanceof DriveError ? e.message : 'Something went wrong. Try again; if it keeps happening, check the server log.'
    if (!(e instanceof DriveError)) console.error('[drive import] failed', e)
  } finally {
    r.finishedAt = Date.now()
  }
}

// starts it in the background; false if this client already has one running
export function startDriveImport(clientId: string, folderId: string, byUserId: string) {
  const now = runs.get(clientId)
  if (now && !now.finishedAt) return false
  const r: DriveRun = { folder: '', startedAt: Date.now(), finishedAt: null, found: 0, done: 0, added: 0, skipped: 0, failed: [], error: null }
  runs.set(clientId, r)
  void run(clientId, folderId, byUserId, r)
  return true
}
