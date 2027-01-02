import type { ReactNode } from 'react'

// Markdown → React, safely: text is never treated as HTML. Supports headings, lists, quotes, tables, rules,
// **bold**, *italic*, `code`, [links](https://…) (only http/https links become links) and ![images](/media/…)
// (only images the hub saved itself: src/lib/media.ts and the photo library). Deliverable articles use
// src/components/Article.tsx instead, which reads Markdown the same way.
const safeHref = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : null)
const image = /^\s*!\[([^\]]*)\]\((\/media\/(?:library\/)?[\w-]+\/[\w.-]+)\)\s*$/

function inline(text: string, key: string): ReactNode[] {
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|`([^`]+)`/g
  const out: ReactNode[] = []
  let last = 0, m: RegExpExecArray | null, n = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}-${n++}`
    if (m[1] !== undefined) { const h = safeHref(m[2]); out.push(h ? <a key={k} href={h} target="_blank" rel="noopener noreferrer nofollow">{m[1]}</a> : m[1]) }
    else if (m[3] !== undefined) out.push(<strong key={k}>{m[3]}</strong>)
    else if (m[4] !== undefined) out.push(<em key={k}>{m[4]}</em>)
    else if (m[5] !== undefined) out.push(<code key={k}>{m[5]}</code>)
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text, className = 'article' }: { text: string | null | undefined; className?: string }) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), out: ReactNode[] = []
  const li = /^\s*([-*+•●▪◦]|\d+[.)])\s+/
  let i = 0, b = 0
  while (i < lines.length) {
    const line = lines[i], k = `b${b++}`
    if (!line.trim()) { i++; continue }
    const img = image.exec(line)
    if (img) { out.push(<p key={k} className="article-img"><img src={img[2]} alt={img[1]} loading="lazy" /></p>); i++; continue }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { const level = Math.min(6, h[1].length + 1), H = `h${level}` as 'h2'; out.push(<H key={k}>{inline(h[2], k)}</H>); i++; continue }
    if (li.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line), items: ReactNode[] = []
      const same = (l: string) => li.test(l) && /^\s*\d+[.)]/.test(l) === ordered
      while (i < lines.length) {
        if (same(lines[i])) { items.push(<li key={items.length}>{inline(lines[i++].replace(li, ''), `${k}-${items.length}`)}</li>); continue }
        let j = i; while (j < lines.length && !lines[j].trim()) j++
        if (j > i && j < lines.length && same(lines[j])) { i = j; continue }
        break
      }
      out.push(ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>); continue
    }
    if (/^>\s?/.test(line)) { const q: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out.push(<blockquote key={k}>{inline(q.join(' '), k)}</blockquote>); continue }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.push(<hr key={k} />); i++; continue }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++])
      const cells = (r: string) => r.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim())
      const sep = (r: string) => /^\s*\|?\s*(?::-+:?|-+:|-{2,})\s*(\|\s*(?::-+:?|-+:|-{2,})\s*)*\|?\s*$/.test(r)
      const head = rows.length > 1 && sep(rows[1]) ? cells(rows[0]) : null, body = rows.slice(head ? 2 : 0).filter((r) => !sep(r))
      out.push(<div key={k} className="overflow-x-auto"><table>
        {head && <thead><tr>{head.map((c, n) => <th key={n}>{inline(c, `${k}h${n}`)}</th>)}</tr></thead>}
        <tbody>{body.map((r, rn) => <tr key={rn}>{cells(r).map((c, n) => <td key={n}>{inline(c, `${k}r${rn}c${n}`)}</td>)}</tr>)}</tbody></table></div>)
      continue
    }
    const para: ReactNode[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>\s?|\s*\|)/.test(lines[i]) && !li.test(lines[i]) && !image.test(lines[i])) {
      if (para.length) para.push(<br key={`br${para.length}`} />)
      para.push(...inline(lines[i++], `${k}p${para.length}`))
    }
    out.push(<p key={k}>{para}</p>)
  }
  return <div className={className}>{out}</div>
}
