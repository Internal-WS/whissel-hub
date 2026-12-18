// Brings the article text in from each deliverable's Google Doc (the doc link the sheets import stored).
// Used by `pnpm docs:import` and, while SHEETS_SYNC=on and DOCS_FROM is set, by the nightly run.
// - Only deliverables whose month is DOCS_FROM (YYYY-MM) or later are read (--undated adds those with no month).
// - A doc with a tab named like "Refreshed" uses that tab (the current version); otherwise the first tab.
// - Fills the article (Markdown), the H1, meta title, meta description and slug. The doc's title heading comes off the
//   top of the article into the H1, and the other headings move up a level to the hub's (src/lib/article.ts). Deliverables
//   edited in the hub (updated_at after imported_at) only get their empty fields filled, the same rule as the sheets sync.
// - What it changes is written to the deliverable's History (item_events) as by "Google Docs".
// - Images in the doc are downloaded once into UPLOADS_DIR (src/lib/media.ts) and shown in the article as ![alt](/media/<item>/<file>).
// Needs the Google sign-in to include Google Docs (re-run `pnpm google:token --save` if it says access is missing).
/* eslint-disable @typescript-eslint/no-explicit-any -- Docs API JSON is loosely typed */
import { and, eq, gte, isNull, like, lte, or } from 'drizzle-orm'
import { clients, contentItems } from '../db/schema'
import { db, getJson } from './common'
import { googleToken } from './google'
import { saveDocImage } from '../lib/media'
import { changedFields, logEvent } from '../lib/events'
import { headingsIn, takeTitle } from '../lib/article'

const SCOPE = 'https://www.googleapis.com/auth/documents.readonly'
const FIELDS = ['content', 'h1', 'metaTitle', 'metaDescription', 'urlSlug'] as const
type Parsed = Record<(typeof FIELDS)[number], string | null>

export type DocsResult = { read: number; updated: number; keptHubEdits: number; failed: { title: string; why: string }[] }

export const docId = (url: string | null) => /docs\.google\.com\/document\/d\/([\w-]{20,})/.exec(url ?? '')?.[1] ?? null

export async function syncDocs(opts: { write: boolean; from: string; to?: string; undated?: boolean; only?: string; log?: (line: string) => void }): Promise<DocsResult> {
  const log = opts.log ?? (() => {})
  if (!/^\d{4}-\d{2}$/.test(opts.from)) throw new Error('DOCS_FROM must look like 2026-11')
  if (opts.to && !/^\d{4}-\d{2}$/.test(opts.to)) throw new Error('--to must look like 2026-12')
  const rows = await db.select({ item: contentItems, slug: clients.slug }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(
      like(contentItems.docUrl, '%docs.google.com/document/%'),
      or(and(gte(contentItems.period, `${opts.from}-01`), opts.to ? lte(contentItems.period, `${opts.to}-01`) : undefined), opts.undated ? isNull(contentItems.period) : undefined),
      opts.only ? eq(clients.slug, opts.only) : undefined,
    ))
  const res: DocsResult = { read: 0, updated: 0, keptHubEdits: 0, failed: [] }
  log(`Reading ${rows.length} Google Docs (deliverables from ${opts.from}${opts.to ? ` to ${opts.to}` : ' on'}${opts.undated ? ', and those with no month' : ''})…`)

  let next = 0
  const worker = async () => {
    while (next < rows.length) {
      const { item: it } = rows[next++], id = docId(it.docUrl)
      const name = it.title || it.keyword || it.id
      if (!id) continue
      let doc: any
      try { doc = await fetchDoc(id) } catch (e) {
        const why = e instanceof Error ? e.message : String(e)
        if (/^403 .*(insufficient|scope)/i.test(why)) throw new Error('the Google sign-in has no Google Docs access yet: run `pnpm google:token --save` again')
        if (/^403 .*(has not been used|is disabled)/i.test(why)) throw new Error('the Google Docs API is off in the Google Cloud project: turn it on under APIs & Services → Library → Google Docs API')
        res.failed.push({ title: name, why: /^40[34]/.test(why) ? 'no access to this doc, or it was deleted' : why }); continue
      }
      res.read++
      const want = parseDoc(doc)
      if (want.content && opts.write) want.content = await placeImages(want.content, doc, it.id, (why) => res.failed.push({ title: `${name} (an image)`, why }))
      const edited = !it.importedAt || it.updatedAt > it.importedAt
      const set: Partial<Parsed> = {}
      for (const f of FIELDS) if (want[f] && want[f] !== it[f] && (!edited || !it[f])) set[f] = want[f]
      // an article edited in the hub that still opens with its title heading keeps it there, rather than showing it twice
      if (edited && set.h1 && /^#\s/.test((it.content ?? '').trimStart())) delete set.h1
      // an edited article still gets the doc's images when its text is the same apart from them
      if (edited && want.content && it.content && want.content !== it.content && withoutImages(want.content) === withoutImages(it.content)) set.content = want.content
      if (!Object.keys(set).length) continue
      res.updated++
      if (edited) res.keptHubEdits++
      if (!opts.write) continue
      const now = new Date()
      // new article text replaces the editor's copy (src/lib/article.ts reads the Markdown until someone edits it)
      const write = set.content ? { ...set, contentJson: null } : set
      // same rule as the sheets sync: only an unedited deliverable gets stamped as synced
      await db.update(contentItems).set(edited ? write : { ...write, importedAt: now, updatedAt: now }).where(eq(contentItems.id, it.id))
      await logEvent(db, { itemId: it.id, type: 'edited', fields: changedFields(it.kind, it, set), byName: 'Google Docs', createdAt: now })
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return res
}

const withoutImages = (t: string) => t.replace(/!\[[^\]]*\]\([^)\s]*\)\n*/g, '').replace(/\s+/g, ' ').trim()

// the doc's images: ![alt](gdoc-image:<objectId>) → the saved copy's address; an image that can't be saved is left out
async function placeImages(md: string, doc: any, itemId: string, fail: (why: string) => void) {
  const objects: Record<string, any> = Object.assign({}, ...flatTabs(doc.tabs).map((t) => t.documentTab?.inlineObjects ?? {}))
  const refs = [...new Set([...md.matchAll(/\(gdoc-image:([^)\s]+)\)/g)].map((m) => m[1]))]
  const urls = new Map<string, string | null>()
  for (const id of refs) {
    const uri = objects[id]?.inlineObjectProperties?.embeddedObject?.imageProperties?.contentUri
    try { urls.set(id, uri ? await saveDocImage(db, itemId, id, uri) : null) } catch (e) { urls.set(id, null); fail(e instanceof Error ? e.message : String(e)) }
  }
  return md.replace(/!\[([^\]]*)\]\(gdoc-image:([^)\s]+)\)/g, (_, alt, id) => (urls.get(id) ? `![${alt}](${urls.get(id)})` : '')).replace(/\n{3,}/g, '\n\n')
}

// Docs allows about 300 reads a minute; wait and retry when it says slow down. Also retried: "API has not been used",
// which Google sends for a few minutes after the API is switched on, until every server knows.
export async function fetchDoc(id: string, tries = 4): Promise<any> {
  const token = await googleToken(SCOPE)
  try {
    return await getJson(`https://docs.googleapis.com/v1/documents/${id}?includeTabsContent=true`, { headers: { authorization: `Bearer ${token}` } })
  } catch (e) {
    if (tries > 1 && e instanceof Error && (/^(429|5\d\d) /.test(e.message) || /^403 .*has not been used/.test(e.message))) { await new Promise((r) => setTimeout(r, 30_000)); return fetchDoc(id, tries - 1) }
    throw e
  }
}

// ---- Google Doc → Markdown ----

export const flatTabs = (tabs: any[] = []): any[] => tabs.flatMap((t) => [t, ...flatTabs(t.childTabs)])

export function parseDoc(doc: any): Parsed {
  const tabs = flatTabs(doc.tabs).map((t) => ({ title: String(t.tabProperties?.title ?? ''), md: toMarkdown(t.documentTab) }))
    .filter((t) => t.md.replace(/\s/g, '').length > 200)
  const tab = tabs.filter((t) => /refresh/i.test(t.title)).at(-1) ?? tabs[0]
  return tab ? split(tab.md) : { content: null, h1: null, metaTitle: null, metaDescription: null, urlSlug: null }
}

export function toMarkdown(tab: any): string {
  if (!tab?.body?.content) return ''
  const lists = tab.lists ?? {}, objects = tab.inlineObjects ?? {}
  const block = (els: any[]): string[] => els.flatMap((el) => {
    if (el.paragraph) return [para(el.paragraph, lists, objects)]
    if (el.table) {
      const rows = (el.table.tableRows ?? []).map((r: any) => (r.tableCells ?? []).map((c: any) => block(c.content ?? []).join(' ').replace(/\|/g, '/').replace(/\s+/g, ' ').trim()))
      const width = Math.max(0, ...rows.map((r: string[]) => r.length))
      if (!rows.length || !width) return []
      // writers often type the header row in a body row with a blank row above it: drop blank rows
      const kept = rows.filter((r: string[]) => r.some(Boolean)).map((r: string[]) => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`)
      return kept.length ? ['', kept[0], `|${' --- |'.repeat(width)}`, ...kept.slice(1), ''] : []
    }
    return []
  })
  return block(tab.body.content).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function para(p: any, lists: any, objects: any): string {
  const style = String(p.paragraphStyle?.namedStyleType ?? '')
  const level = style === 'TITLE' ? 1 : Number(/^HEADING_(\d)$/.exec(style)?.[1] ?? 0)
  // images sit in their own paragraph in the Markdown, before the paragraph's text
  const images = (p.elements ?? []).flatMap((e: any) => {
    const id = e.inlineObjectElement?.inlineObjectId, o = id && objects[id]?.inlineObjectProperties?.embeddedObject
    if (!o?.imageProperties) return []
    const alt = String(o.description || o.title || '').replace(/[[\]\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
    return [`![${alt}](gdoc-image:${id})`]
  })
  const img = images.length ? `${images.join('\n\n')}\n\n` : ''
  let text = (p.elements ?? []).map((e: any) => run(e.textRun, level > 0)).join('')
  text = text.replace(/\u000b/g, ' ').replace(/\n/g, ' ').replace(/[ \t]+/g, ' ').trim()
  // writers paste Markdown into docs (### **Question**): take it as written, without the escapes
  text = text.replace(/\\([#*|_])/g, '$1').replace(/\*\*\*\*/g, '')
  if (!text) return img.trim()
  if (img) return img + para({ ...p, elements: (p.elements ?? []).filter((e: any) => !e.inlineObjectElement) }, lists, objects)
  if (level) return `${'#'.repeat(Math.min(level, 6))} ${text.replace(/\*\*/g, '')}`
  if (/^#{1,6}\s/.test(text)) return text.replace(/\*\*/g, '')
  if (p.bullet) {
    const n = p.bullet.nestingLevel ?? 0, glyph = lists[p.bullet.listId]?.listProperties?.nestingLevels?.[n]?.glyphType
    const item = text.replace(/^(\d+\.\s+)?#{1,6}\s+/, '').replace(/^\*\*(.+)\*\*$/, '**$1**')
    return `${'  '.repeat(n)}${glyph && glyph !== 'GLYPH_TYPE_UNSPECIFIED' ? '1.' : '-'} ${item}`
  }
  return text
}

function run(r: any, heading: boolean): string {
  if (!r?.content) return ''
  const raw: string = r.content, s = r.textStyle ?? {}
  const core = raw.trim()
  if (!core) return raw
  const lead = raw.slice(0, raw.indexOf(core[0])), tail = raw.slice(raw.lastIndexOf(core.at(-1)!) + 1)
  let out = core
  if (s.link?.url && /^https?:\/\//i.test(s.link.url)) out = `[${out.replace(/[[\]]/g, '')}](${s.link.url.replace(/[()\s]/g, encodeURIComponent)})`
  if (s.bold && !heading) out = `**${out}**`
  return lead + out + tail
}

// Pull the SEO block (meta title, description, slug) off the top; the article starts at the first main heading.
const LABEL = /^(meta\s*title|seo\s*title|title\s*tag|meta\s*description|url\s*slug|slug|primary\s*keyword|secondary\s*keywords?|seo\s*metadata)\b[^:]*:?\s*(.*)$/i

function split(md: string): Parsed {
  const lines = md.split('\n'), plain = (l: string) => l.replace(/\*\*/g, '').replace(/^[-#\s]+/, '').trim()
  const meta: Record<string, string> = {}
  for (let i = 0; i < lines.length && i < 60; i++) {
    const m = LABEL.exec(plain(lines[i]))
    if (!m) continue
    const key = m[1].toLowerCase().replace(/\s+/g, ' ').replace(/^(seo title|title tag)$/, 'meta title')
    let v = m[2].trim()
    if (!v) for (let j = i + 1; j < lines.length && j < i + 4; j++) if (plain(lines[j])) { if (!LABEL.test(plain(lines[j]))) v = plain(lines[j]); break }
    if (v && !meta[key]) meta[key] = v
  }
  const isMeta = (l: string) => LABEL.test(plain(l))
  let start = lines.findIndex((l) => /^# /.test(l) && !isMeta(l))
  if (start < 0) start = lines.findIndex((l) => /^#{1,6} /.test(l) && !isMeta(l))
  let body = start >= 0 ? lines.slice(start) : lines.filter((l) => !isMeta(l))
  body = body.filter((l, n, a) => !(n > 0 && !l.trim() && !a[n - 1].trim()))
  // the title heading becomes the H1; the article keeps the rest, with the hub's heading levels
  const { title, rest } = takeTitle(body.join('\n'))
  const content = headingsIn(rest).trim()
  const slug = (meta['url slug'] ?? meta.slug ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, '')
  return {
    content: content.length > 200 ? content : null,
    h1: title,
    metaTitle: meta['meta title']?.slice(0, 200) || null,
    metaDescription: meta['meta description']?.slice(0, 400) || null,
    urlSlug: slug && /^[\w\-/]+$/.test(slug) ? slug : null,
  }
}
