// Articles: what the editor saves (Tiptap / ProseMirror JSON in content_json) and the Markdown copy kept next to it
// (content), which the AI check, word counts, CSV downloads and the Google Docs import read.
// - Every save from the editor goes through sanitizeDoc, then content = docToMarkdown(doc), and the doc keeps a
//   fingerprint of that Markdown (md).
// - Anything else that writes content (the Google Docs import, the sheets sync, a data import) leaves content_json
//   behind. Its fingerprint then no longer matches, so the article is read from the Markdown instead (articleFor):
//   the hub never shows an out-of-date copy.
// - sanitizeDoc keeps only what the editor makes: paragraphs, headings, lists, quotes, tables, dividers, images saved
//   in the hub, and bold / italic / underline / strike / code / links (http, https, mailto, tel).
// Plain TypeScript, no Next.js or Node: the editor (browser), the server and the nightly jobs all use it.
import type { ArticleDoc, ArticleMark, ArticleNode } from '../db/schema'

export type ImageAlign = 'center' | 'left' | 'right'
export const IMAGE_ALIGNS: ImageAlign[] = ['center', 'left', 'right']
export const IMAGE_WIDTHS = [25, 50, 75, 100]
const TEXT_ALIGNS = ['center', 'right', 'justify'] // left is the default and isn't stored
const MARKS = ['bold', 'italic', 'underline', 'strike', 'code', 'link']
const MAX_NODES = 50_000, MAX_CHARS = 500_000, MAX_DEPTH = 24

// ── links and images an article may keep
export function safeHref(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const u = v.trim()
  if (!u || u.length > 2000 || /[\u0000- \u007f]/.test(u)) return null
  return /^(https?:\/\/[^/?#]+|mailto:[^@]+@[^@]+|tel:\+?[0-9])/i.test(u) ? u : null
}

// images the hub saved itself: the client's photo library, or images brought in from the deliverable's Google Doc
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const HUB_IMAGE = new RegExp(`^/media/(?:library/(${UUID})/[0-9a-f-]{36}(?:-preview)?\\.(?:webp|gif|jpg)|(${UUID})/[\\w-][\\w.-]{0,119}\\.(?:png|jpg|gif|webp))$`, 'i')
export type ImageScope = { clientId?: string | null; itemId?: string | null }
export function imageOk(src: unknown, scope?: ImageScope): src is string {
  if (typeof src !== 'string') return false
  const m = HUB_IMAGE.exec(src)
  if (!m) return false
  if (!scope) return true
  const same = (a: string, b?: string | null) => !!b && a.toLowerCase() === b.toLowerCase()
  return m[1] ? same(m[1], scope.clientId) : same(m[2], scope.itemId)
}

// a short fingerprint of the Markdown a doc was saved with (cyrb53; it only tells whether content changed since)
export function mdHash(s: string) {
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

type Stored = { content: string | null; contentJson: ArticleDoc | null }
// the editor's copy, if it is still the one the Markdown was made from
export const articleDoc = (i: Stored) => (i.contentJson && i.contentJson.md === mdHash(i.content ?? '') ? i.contentJson : null)
// the article to show or edit: the editor's copy, or the Markdown read into the same shape
export const articleFor = (i: Stored): ArticleDoc | null => articleDoc(i) ?? markdownToDoc(i.content)
// what the server stores after an editor save
export function storedArticle(doc: ArticleDoc | null): Stored {
  if (!doc) return { content: null, contentJson: null }
  const content = docToMarkdown(doc) || null
  return { content, contentJson: { type: 'doc', content: doc.content, md: mdHash(content ?? '') } }
}

// ── Markdown written outside the hub (the Google Docs import, the Claude and Grok connector)
// Ordinary Markdown has the page's title as a # heading at the top and its sections as ##. The hub keeps the title
// apart, as the deliverable's H1 (content_items.h1), and stores the editor's headings one # shorter (# = H2, ## = H3,
// as markdownToDoc reads them).
const MD_HEADING = /^(#{1,6})(\s+.*)$/
// a # heading at the very top is the page's H1: it comes back as plain text, and the rest without it
export function takeTitle(md: string): { title: string | null; rest: string } {
  const lines = md.replace(/\r\n?/g, '\n').split('\n'), first = lines.findIndex((l) => l.trim())
  const m = first >= 0 ? /^#\s+(.*\S)\s*$/.exec(lines[first]) : null
  if (!m) return { title: null, rest: lines.join('\n') }
  lines.splice(first, 1)
  const title = m[1].replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1').replace(/\*\*|__/g, '').replace(/\s+#+$/, '').replace(/\s+/g, ' ').trim()
  return { title: title.slice(0, 300) || null, rest: lines.join('\n') }
}
// ordinary Markdown headings → the hub's: ## → #, ### → ##… (another # heading further down stays an H2)
export const headingsIn = (md: string) => md.split('\n').map((l) => { const h = MD_HEADING.exec(l); return h ? '#'.repeat(Math.max(1, h[1].length - 1)) + h[2] : l }).join('\n')
// the hub's headings → ordinary Markdown, to hand an article to someone outside the hub
export const headingsOut = (md: string) => md.split('\n').map((l) => { const h = MD_HEADING.exec(l); return h ? '#'.repeat(Math.min(6, h[1].length + 1)) + h[2] : l }).join('\n')

// ── cleaning what the browser sent
type Ctx = { scope?: ImageScope; nodes: number; chars: number }
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
const attrsOf = (n: Record<string, unknown>) => (n.attrs && typeof n.attrs === 'object' ? (n.attrs as Record<string, unknown>) : {})
const int = (v: unknown) => { const n = Number(v); return Number.isInteger(n) ? n : null }
const level = (v: unknown) => Math.min(6, Math.max(2, int(v) ?? 2))

export function sanitizeDoc(input: unknown, scope?: ImageScope): ArticleDoc | null {
  if (!input || typeof input !== 'object' || (input as { type?: unknown }).type !== 'doc') return null
  const ctx: Ctx = { scope, nodes: 0, chars: 0 }
  const content = blocks((input as { content?: unknown }).content, ctx, 0)
  const empty = (n: ArticleNode) => n.type === 'paragraph' && !n.content
  while (content.length && empty(content[0])) content.shift()
  while (content.length && empty(content[content.length - 1])) content.pop()
  const doc: ArticleDoc = { type: 'doc', content }
  return hasSomething(doc) ? doc : null
}

function blocks(list: unknown, ctx: Ctx, depth: number, inTable = false): ArticleNode[] {
  const out: ArticleNode[] = []
  for (const n of arr(list)) {
    if (++ctx.nodes > MAX_NODES || depth > MAX_DEPTH || ctx.chars > MAX_CHARS) break
    const b = block(n, ctx, depth, inTable)
    if (b) out.push(b)
  }
  return out
}

function block(n: Record<string, unknown>, ctx: Ctx, depth: number, inTable: boolean): ArticleNode | null {
  const a = attrsOf(n)
  const aligned = (node: ArticleNode): ArticleNode => (TEXT_ALIGNS.includes(a.textAlign as string) ? { ...node, attrs: { ...node.attrs, textAlign: a.textAlign } } : node)
  const withContent = (node: ArticleNode, content: ArticleNode[] | undefined): ArticleNode => (content?.length ? { ...node, content } : node)
  switch (n.type) {
    case 'paragraph': return aligned(withContent({ type: 'paragraph' }, inline(n.content, ctx)))
    case 'heading': return aligned(withContent({ type: 'heading', attrs: { level: level(a.level) } }, inline(n.content, ctx)))
    case 'blockquote': { const c = blocks(n.content, ctx, depth + 1, inTable); return c.length ? { type: 'blockquote', content: c } : null }
    case 'bulletList':
    case 'orderedList': {
      const items = arr(n.content).filter((x) => x.type === 'listItem').map((x) => listItem(x, ctx, depth + 1, inTable)).filter((x): x is ArticleNode => !!x)
      if (!items.length) return null
      const start = int(a.start)
      return { type: n.type, ...(n.type === 'orderedList' && start && start > 1 && start < 100_000 ? { attrs: { start } } : {}), content: items }
    }
    case 'horizontalRule': return { type: 'horizontalRule' }
    case 'image': return image(a, ctx)
    case 'table': return inTable ? null : table(n, ctx, depth + 1)
    default: return null
  }
}

function listItem(n: Record<string, unknown>, ctx: Ctx, depth: number, inTable: boolean): ArticleNode | null {
  if (++ctx.nodes > MAX_NODES) return null
  const c = blocks(n.content, ctx, depth + 1, inTable).filter((b) => b.type !== 'table' && b.type !== 'image' && b.type !== 'horizontalRule')
  if (c[0]?.type !== 'paragraph') c.unshift({ type: 'paragraph' }) // a list item starts with a paragraph
  return { type: 'listItem', content: c }
}

function image(a: Record<string, unknown>, ctx: Ctx): ArticleNode | null {
  if (!imageOk(a.src, ctx.scope)) return null
  const alt = typeof a.alt === 'string' ? a.alt.replace(/\s+/g, ' ').trim().slice(0, 250) : ''
  const align = IMAGE_ALIGNS.includes(a.align as ImageAlign) ? a.align : 'center'
  const width = IMAGE_WIDTHS.includes(Number(a.width)) ? Number(a.width) : 100
  return { type: 'image', attrs: { src: a.src, alt, align, width } }
}

function table(n: Record<string, unknown>, ctx: Ctx, depth: number): ArticleNode | null {
  const rows: ArticleNode[] = []
  for (const r of arr(n.content)) {
    if (r.type !== 'tableRow' || ++ctx.nodes > MAX_NODES) continue
    const cells: ArticleNode[] = []
    for (const c of arr(r.content)) {
      if ((c.type !== 'tableCell' && c.type !== 'tableHeader') || ++ctx.nodes > MAX_NODES) continue
      const ca = attrsOf(c), colspan = int(ca.colspan), rowspan = int(ca.rowspan)
      const span = { ...(colspan && colspan > 1 && colspan <= 50 ? { colspan } : {}), ...(rowspan && rowspan > 1 && rowspan <= 500 ? { rowspan } : {}) }
      const content = blocks(c.content, ctx, depth + 1, true)
      cells.push({ type: c.type, ...(Object.keys(span).length ? { attrs: span } : {}), content: content.length ? content : [{ type: 'paragraph' }] })
    }
    if (cells.length) rows.push({ type: 'tableRow', content: cells })
  }
  return rows.length ? { type: 'table', content: rows } : null
}

function inline(list: unknown, ctx: Ctx): ArticleNode[] | undefined {
  const out: ArticleNode[] = []
  for (const n of arr(list)) {
    if (++ctx.nodes > MAX_NODES || ctx.chars > MAX_CHARS) break
    if (n.type === 'hardBreak') { out.push({ type: 'hardBreak' }); continue }
    if (n.type !== 'text' || typeof n.text !== 'string') continue
    const text = n.text.replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '')
    if (!text) continue
    ctx.chars += text.length
    const marks = cleanMarks(n.marks)
    out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text })
  }
  return out.length ? out : undefined
}

function cleanMarks(list: unknown): ArticleMark[] {
  const out: ArticleMark[] = []
  for (const m of arr(list)) {
    const t = m.type as string
    if (!MARKS.includes(t) || out.some((x) => x.type === t)) continue
    if (t === 'link') { const href = safeHref(attrsOf(m).href); if (href) out.push({ type: 'link', attrs: { href } }) }
    else out.push({ type: t })
  }
  return out.some((m) => m.type === 'code') ? [{ type: 'code' }] : out // code can't carry other marks in the editor
}

function hasSomething(doc: ArticleDoc) {
  const walk = (list?: ArticleNode[]): boolean => !!list?.some((n) => n.type === 'image' || (n.type === 'text' && !!n.text?.trim()) || walk(n.content))
  return walk(doc.content)
}

// images in an article, for the alt text warnings
export function docImages(doc: ArticleDoc | null) {
  const out: { src: string; alt: string }[] = []
  const walk = (list?: ArticleNode[]) => list?.forEach((n) => { if (n.type === 'image') out.push({ src: String(n.attrs?.src ?? ''), alt: String(n.attrs?.alt ?? '') }); walk(n.content) })
  walk(doc?.content)
  return out
}

// ── doc → Markdown (the copy in content). Headings: h2 is "#", the hub's own convention (see markdownToDoc).
export function docToMarkdown(doc: ArticleDoc | null): string {
  if (!doc) return ''
  return blocksMd(doc.content, '').join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

function blocksMd(list: ArticleNode[] | undefined, indent: string): string[] {
  return (list ?? []).map((n) => blockMd(n, indent)).filter((s) => s.trim() !== '')
}

function blockMd(n: ArticleNode, indent: string): string {
  switch (n.type) {
    case 'paragraph': return inlineMd(n.content).split('\n').map((l) => indent + l).join('\n')
    case 'heading': return `${indent}${'#'.repeat(level(n.attrs?.level) - 1)} ${inlineMd(n.content).replace(/\n/g, ' ')}`
    case 'blockquote': return blocksMd(n.content, '').join('\n\n').split('\n').map((l) => `${indent}> ${l}`.trimEnd()).join('\n')
    case 'bulletList':
    case 'orderedList': {
      const start = int(n.attrs?.start) ?? 1
      return (n.content ?? []).map((li, k) => {
        const mark = n.type === 'orderedList' ? `${start + k}. ` : '- '
        const [first, ...rest] = li.content ?? []
        const head = first?.type === 'paragraph' ? inlineMd(first.content).replace(/\n/g, ' ') : ''
        const more = blocksMd(first?.type === 'paragraph' ? rest : li.content, `${indent}  `)
        return [`${indent}${mark}${head}`, ...more].join('\n')
      }).join('\n')
    }
    case 'horizontalRule': return `${indent}---`
    case 'image': return `${indent}![${String(n.attrs?.alt ?? '').replace(/[[\]\n]/g, ' ')}](${n.attrs?.src})`
    case 'table': {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => blocksMd(c.content, '').join(' ').replace(/\n/g, ' ').replace(/\|/g, '/').trim()))
      if (!rows.length) return ''
      const lines = rows.map((r) => `${indent}| ${r.join(' | ')} |`)
      const head = (n.content?.[0]?.content ?? []).every((c) => c.type === 'tableHeader')
      if (head) lines.splice(1, 0, `${indent}| ${rows[0].map(() => '---').join(' | ')} |`)
      return lines.join('\n')
    }
    default: return ''
  }
}

function inlineMd(list: ArticleNode[] | undefined): string {
  const nodes = list ?? []
  let out = '', i = 0
  while (i < nodes.length) {
    const href = linkOf(nodes[i])
    if (href) { // keep one link around neighbouring text with the same address
      let j = i, text = ''
      while (j < nodes.length && linkOf(nodes[j]) === href) text += runMd(nodes[j++])
      out += `[${text}](${href})`
      i = j
    } else out += runMd(nodes[i++])
  }
  return out
}
const linkOf = (n: ArticleNode) => (n.marks?.find((m) => m.type === 'link')?.attrs?.href as string | undefined) ?? null
function runMd(n: ArticleNode): string {
  if (n.type === 'hardBreak') return '\n'
  let text = n.text ?? ''
  const has = (t: string) => !!n.marks?.some((m) => m.type === t)
  const wrap = (s: string, w: string) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!; return m[2] ? `${m[1]}${w}${m[2]}${w}${m[3]}` : s }
  if (has('code')) return wrap(text, '`')
  if (has('strike')) text = wrap(text, '~~')
  if (has('italic')) text = wrap(text, '*')
  if (has('bold')) text = wrap(text, '**')
  return text
}

// ── Markdown → doc: the same rules the hub has always used to show Markdown (src/components/Markdown.tsx):
// "#" is a section heading (h2), "##" h3 and so on; lines in one paragraph keep their breaks.
const LI = /^\s*([-*+•●▪◦]|\d+[.)])\s+/
const IMG_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/
export function markdownToDoc(md: string | null | undefined): ArticleDoc | null {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n'), out: ArticleNode[] = []
  const para = (text: string): ArticleNode => { const c = inlineDoc(text); return c.length ? { type: 'paragraph', content: c } : { type: 'paragraph' } }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const img = IMG_LINE.exec(line)
    if (img && imageOk(img[2])) { out.push({ type: 'image', attrs: { src: img[2], alt: img[1].trim().slice(0, 250), align: 'center', width: 100 } }); i++; continue }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { const c = inlineDoc(h[2]); out.push({ type: 'heading', attrs: { level: Math.min(6, h[1].length + 1) }, ...(c.length ? { content: c } : {}) }); i++; continue }
    if (LI.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line), items: ArticleNode[] = []
      const same = (l: string) => LI.test(l) && /^\s*\d+[.)]/.test(l) === ordered
      const start = ordered ? parseInt(line.trim(), 10) : 1
      while (i < lines.length) {
        if (same(lines[i])) { items.push({ type: 'listItem', content: [para(lines[i++].replace(LI, ''))] }); continue }
        let j = i
        while (j < lines.length && !lines[j].trim()) j++
        if (j > i && j < lines.length && same(lines[j])) { i = j; continue }
        break
      }
      out.push({ type: ordered ? 'orderedList' : 'bulletList', ...(ordered && start > 1 ? { attrs: { start } } : {}), content: items })
      continue
    }
    if (/^>\s?/.test(line)) {
      const q: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''))
      out.push({ type: 'blockquote', content: [para(q.join(' '))] })
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.push({ type: 'horizontalRule' }); i++; continue }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++])
      const cells = (r: string) => r.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim())
      const sep = (r: string) => /^\s*\|?\s*(?::-+:?|-+:|-{2,})\s*(\|\s*(?::-+:?|-+:|-{2,})\s*)*\|?\s*$/.test(r)
      const head = rows.length > 1 && sep(rows[1]) ? cells(rows[0]) : null, body = rows.slice(head ? 2 : 0).filter((r) => !sep(r))
      const row = (cs: string[], type: string): ArticleNode => ({ type: 'tableRow', content: cs.map((c) => ({ type, content: [para(c)] })) })
      const all = [...(head ? [row(head, 'tableHeader')] : []), ...body.map((r) => row(cells(r), 'tableCell'))]
      if (all.length) out.push({ type: 'table', content: all })
      continue
    }
    const parts: ArticleNode[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>\s?|\s*\|)/.test(lines[i]) && !LI.test(lines[i]) && !(IMG_LINE.test(lines[i]) && imageOk(IMG_LINE.exec(lines[i])![2]))) {
      if (parts.length) parts.push({ type: 'hardBreak' })
      parts.push(...inlineDoc(lines[i++]))
    }
    out.push(parts.length ? { type: 'paragraph', content: parts } : { type: 'paragraph' })
  }
  return out.length ? { type: 'doc', content: out } : null
}

const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|~~([^~]+)~~|\*([^*\s][^*]*)\*|`([^`]+)`/g
function inlineDoc(text: string, marks: ArticleMark[] = []): ArticleNode[] {
  const out: ArticleNode[] = [], re = new RegExp(INLINE.source, 'g')
  const push = (t: string, m: ArticleMark[]) => { if (t) out.push(m.length ? { type: 'text', text: t, marks: m } : { type: 'text', text: t }) }
  const add = (t: string) => (marks.some((m) => m.type === t) ? marks : [...marks, { type: t }])
  let last = 0, m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index), marks)
    if (m[1] !== undefined) { const h = safeHref(m[2]); out.push(...inlineDoc(m[1], h && !marks.some((x) => x.type === 'link') ? [...marks, { type: 'link', attrs: { href: h } }] : marks)) }
    else if (m[3] !== undefined) out.push(...inlineDoc(m[3], [...add('bold'), ...(marks.some((x) => x.type === 'italic') ? [] : [{ type: 'italic' }])]))
    else if (m[4] !== undefined) out.push(...inlineDoc(m[4], add('bold')))
    else if (m[5] !== undefined) out.push(...inlineDoc(m[5], add('strike')))
    else if (m[6] !== undefined) out.push(...inlineDoc(m[6], add('italic')))
    else push(m[7], [{ type: 'code' }])
    last = re.lastIndex
  }
  push(text.slice(last), marks)
  return out
}
