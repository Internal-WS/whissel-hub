// The editor's schema: which blocks, marks and attributes an article can have. Shared by the editor
// (src/components/ArticleEditor.tsx) and the checks in scripts; src/lib/article.ts cleans saved articles to the same shape.
import { Node } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Heading from '@tiptap/extension-heading'
import TextAlign from '@tiptap/extension-text-align'
import { TableKit } from '@tiptap/extension-table'
import { IMAGE_WIDTHS, imageOk, safeHref } from './article'

const imgOf = (el: HTMLElement) => (el.tagName === 'IMG' ? el : el.querySelector('img'))

// an image block, drawn with the same markup the article page uses: <figure class="article-img img-left img-w50"><img></figure>.
// Only images saved in the hub are accepted, so pictures pasted from other sites are left out.
const ArticleImage = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null, parseHTML: (el) => imgOf(el)?.getAttribute('src') ?? null, renderHTML: () => ({}) },
      alt: { default: '', parseHTML: (el) => imgOf(el)?.getAttribute('alt') ?? '', renderHTML: () => ({}) },
      align: { default: 'center', parseHTML: (el) => (el.classList.contains('img-left') ? 'left' : el.classList.contains('img-right') ? 'right' : 'center'), renderHTML: () => ({}) },
      width: { default: 100, parseHTML: (el) => { const w = Number(/\bimg-w(\d+)\b/.exec(el.getAttribute('class') ?? '')?.[1]); return IMAGE_WIDTHS.includes(w) ? w : 100 }, renderHTML: () => ({}) },
    }
  },
  parseHTML() {
    return [
      { tag: 'figure', getAttrs: (el) => (imageOk(imgOf(el)?.getAttribute('src')) ? null : false) },
      { tag: 'img[src]', getAttrs: (el) => (imageOk(el.getAttribute('src')) ? null : false) },
    ]
  },
  renderHTML({ node }) {
    const { src, alt, align, width } = node.attrs
    return ['figure', { class: `article-img img-${align} img-w${width}` }, ['img', { src, alt, draggable: 'false' }]]
  },
})

// The page title is the article's h1, so the text starts at h2. A pasted Heading 1 (a Google Doc's title or top
// headings) becomes an h2, as the Docs import does, instead of losing its heading.
const ArticleHeading = Heading.extend({
  parseHTML() {
    return [{ tag: 'h1', attrs: { level: 2 } }, ...(this.parent?.() ?? [])]
  },
}).configure({ levels: [2, 3, 4, 5, 6] })

export const articleExtensions = [
  StarterKit.configure({ codeBlock: false, heading: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: (url) => !!safeHref(url) } }),
  ArticleHeading,
  TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right', 'justify'] }),
  TableKit.configure({ table: { resizable: false } }),
  ArticleImage,
]
