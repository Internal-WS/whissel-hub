import { Fragment, type ReactNode } from 'react'
import type { ArticleDoc, ArticleNode } from '@/db/schema'
import { IMAGE_ALIGNS, IMAGE_WIDTHS, imageOk, safeHref } from '@/lib/article'

// An article (src/lib/article.ts) → React, the same way on the team's page, in QA and in the client portal.
// Text is never treated as HTML; only known parts are drawn, links must be http(s)/mailto/tel and images must be
// ones the hub saved, whatever is stored.
const TEXT_ALIGN: Record<string, string> = { center: 'text-center', right: 'text-right', justify: 'text-justify' }

// h1: the page's headline (the deliverable's H1 field), drawn above the article as it will be on the page
export function Article({ doc, h1, className = 'article' }: { doc: ArticleDoc | null; h1?: string | null; className?: string }) {
  return <div className={className}>{h1 && <h1>{h1}</h1>}{blocks(doc?.content, 'a')}</div>
}

// cell: inside a table cell, where an empty paragraph stays empty (elsewhere it is a blank line, as in the editor)
const blocks = (list: ArticleNode[] | undefined, key: string, cell = false) => (list ?? []).map((n, i) => block(n, `${key}.${i}`, cell))

function block(n: ArticleNode, k: string, cell = false): ReactNode {
  const align = TEXT_ALIGN[String(n.attrs?.textAlign)] || undefined
  switch (n.type) {
    case 'paragraph': return <p key={k} className={align}>{n.content?.length ? inline(n.content, k) : cell ? null : <br />}</p>
    case 'heading': {
      const H = `h${Math.min(6, Math.max(2, Number(n.attrs?.level) || 2))}` as 'h2'
      return <H key={k} className={align}>{inline(n.content, k)}</H>
    }
    case 'bulletList': return <ul key={k}>{blocks(n.content, k)}</ul>
    case 'orderedList': return <ol key={k} start={Number(n.attrs?.start) > 1 ? Number(n.attrs?.start) : undefined}>{blocks(n.content, k)}</ol>
    case 'listItem': return <li key={k}>{blocks(n.content, k)}</li>
    case 'blockquote': return <blockquote key={k}>{blocks(n.content, k)}</blockquote>
    case 'horizontalRule': return <hr key={k} />
    case 'image': {
      const src = n.attrs?.src
      if (!imageOk(src)) return null
      const pos = IMAGE_ALIGNS.includes(n.attrs?.align as 'left') ? String(n.attrs?.align) : 'center'
      const width = IMAGE_WIDTHS.includes(Number(n.attrs?.width)) ? Number(n.attrs?.width) : 100
      return <figure key={k} className={`article-img img-${pos} img-w${width}`}><img src={src} alt={String(n.attrs?.alt ?? '')} loading="lazy" /></figure>
    }
    case 'table': {
      const rows = n.content ?? [], head = rows[0]?.content?.length && rows[0].content.every((c) => c.type === 'tableHeader') ? rows[0] : null
      return (
        <div key={k} className="overflow-x-auto"><table>
          {head && <thead>{block(head, `${k}.h`)}</thead>}
          <tbody>{blocks(head ? rows.slice(1) : rows, k)}</tbody>
        </table></div>
      )
    }
    case 'tableRow': return <tr key={k}>{blocks(n.content, k)}</tr>
    case 'tableHeader':
    case 'tableCell': {
      const Cell = n.type === 'tableHeader' ? 'th' : 'td', span = (v: unknown) => (Number(v) > 1 ? Number(v) : undefined)
      return <Cell key={k} colSpan={span(n.attrs?.colspan)} rowSpan={span(n.attrs?.rowspan)}>{blocks(n.content, k, true)}</Cell>
    }
    default: return null
  }
}

// text runs; neighbouring runs with the same link become one link
function inline(list: ArticleNode[] | undefined, key: string): ReactNode[] {
  const nodes = list ?? [], out: ReactNode[] = []
  let i = 0
  while (i < nodes.length) {
    const href = linkOf(nodes[i]), k = `${key}.${i}`
    if (href) {
      const group: ReactNode[] = []
      while (i < nodes.length && linkOf(nodes[i]) === href) { group.push(run(nodes[i], `${key}.${i}`)); i++ }
      out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer nofollow">{group}</a>)
    } else out.push(run(nodes[i++], k))
  }
  return out
}
const linkOf = (n: ArticleNode) => safeHref(n.marks?.find((m) => m.type === 'link')?.attrs?.href)

function run(n: ArticleNode, k: string): ReactNode {
  if (n.type === 'hardBreak') return <br key={k} />
  if (n.type !== 'text' || !n.text) return null
  const has = (t: string) => !!n.marks?.some((m) => m.type === t)
  let el: ReactNode = n.text
  if (has('code')) return <code key={k}>{el}</code>
  if (has('strike')) el = <s>{el}</s>
  if (has('underline')) el = <u>{el}</u>
  if (has('italic')) el = <em>{el}</em>
  if (has('bold')) el = <strong>{el}</strong>
  return <Fragment key={k}>{el}</Fragment>
}
