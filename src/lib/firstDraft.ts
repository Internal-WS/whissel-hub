// A first draft written by Claude, from either route: the connector (save_draft, Claude in its own app) or the Claude API
// writer (src/lib/aiWriter.ts). Both bring ordinary Markdown in the same way and finish the same way: photos from the
// client's own library chosen by their tags (only when it has none yet), then on to QA1 as the person, logged as done
// through the app. With no matching photo it waits at Needs image. Work QA or the client sent back is never sent on here.
import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { contentImages, contentItems } from '@/db/schema'
import type { Me } from './perm'
import { headingsIn, imageOk, takeTitle, type ImageScope } from './article'
import { IMAGES_FOR, attachLibraryImages, pickImages, type ImagePick } from './imageMatch'
import { WorkflowError, moveItem, submitItem } from './workflow'
import { statusLabel } from './seo'

type Item = typeof contentItems.$inferSelect

// Markdown at the edge. Bots write ordinary Markdown (the title as a # heading, ## sections, ### sub-sections); the hub
// keeps the title as the H1 and stores headings one # shorter (src/lib/article.ts). Images that aren't already the hub's
// are left out: they're added from the client's photo library.
export function toHub(md: string, scope: ImageScope) {
  const { title, rest } = takeTitle(md)
  let images = 0
  const out = headingsIn(rest).replace(/!\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/g, (all, _alt, src) => (imageOk(src, scope) ? all : (images++, '')))
  return { md: out, images, title }
}

// the headings in a stored article (the hub's Markdown: # = H2), for choosing photos by their tags
export const headingsOf = (md: string | null) => (md ?? '').split('\n').filter((l) => /^#{1,6}\s/.test(l)).map((l) => l.replace(/^#+\s*/, ''))

// what a finished first draft still lacks before QA1 can read it
export function missingForQa(it: Item) {
  if (it.kind === 'gbp') return it.body?.trim() ? [] : ['the post copy']
  return ([['the article', it.content], ['the H1', it.h1], ['the meta title', it.metaTitle], ['the meta description', it.metaDescription], ['the URL slug', it.urlSlug]] as const)
    .filter(([, v]) => !v?.trim()).map(([n]) => n)
}

export type Finished = { status: string; picked: ImagePick[]; had: number; sent: Item | null; sentTo: string | null; notSent: string | null }

// photos, then QA1. `via` goes in status_log ('app:Claude'), `app` in the History ('Claude'). The caller runs the AI check
// on `sent` (the hub's own way: aiCheckSoon in a request, aiCheck in the writer).
export async function finishFirstDraft(me: Me, itemId: string, via: string, app: string): Promise<Finished> {
  let now = (await db.query.contentItems.findFirst({ where: eq(contentItems.id, itemId) }))!
  let status = now.status
  if (status === 'planned') { await moveItem(me, now.id, 'drafting', via); status = 'drafting' }
  const out: Finished = { status, picked: [], had: 0, sent: null, sentTo: null, notSent: null }
  if (!['drafting', 'needs_image'].includes(status)) return out
  out.had = (await db.select({ n: sql<number>`count(*)::int` }).from(contentImages).where(eq(contentImages.itemId, now.id)))[0]?.n ?? 0
  if (!out.had) {
    out.picked = await pickImages(now.clientId, { keyword: now.keyword, h1: now.h1, title: now.title, headings: headingsOf(now.content), body: now.kind === 'gbp' ? now.body : null }, IMAGES_FOR(now.kind))
    if (out.picked.length) await attachLibraryImages(now.id, now.clientId, out.picked.map((x) => x.id), me.id, app)
  }
  now = { ...now, status }
  const missing = missingForQa(now)
  if (missing.length) out.notSent = `Not sent to QA yet: it still needs ${missing.join(', ')}.`
  else if (!out.had && !out.picked.length) {
    if (status !== 'needs_image') { await moveItem(me, now.id, 'needs_image', via); out.status = 'needs_image' }
    out.notSent = 'Not sent to QA: none of the photos in the client’s library have tags that match this one, so it’s at Needs image for the person to add one (or tag more photos) and send it on.'
  } else {
    try {
      out.sent = await submitItem(me, now.id, via)
      out.status = out.sent.status
      out.sentTo = statusLabel(out.sent.status, now.kind)
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e
      out.notSent = `Saved, but not sent to QA: ${e.message}`
    }
  }
  return out
}
