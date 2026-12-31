// Images needed → Live site: which pages may be read, and which photos are found on one (src/lib/siteImages.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { imagesIn, sitePage } from '../src/lib/siteImages'

test('only https pages on the client’s own site are read', () => {
  assert.deepEqual(sitePage('', 'www.acme.ca'), { url: 'https://acme.ca/' })
  assert.deepEqual(sitePage('http://www.acme.ca/roofing#top', 'https://acme.ca'), { url: 'https://www.acme.ca/roofing' })
  assert.deepEqual(sitePage('shop.acme.ca/a', 'acme.ca'), { url: 'https://shop.acme.ca/a' })
  assert.ok('error' in sitePage('https://evil.com/', 'acme.ca'))
  assert.ok('error' in sitePage('https://acme.ca.evil.com/', 'acme.ca'))
  assert.ok('error' in sitePage('https://user:pw@acme.ca/', 'acme.ca'))
  assert.ok('error' in sitePage('', null))
})

test('photos on a page: biggest version, no logos, icons or tiny images, social image first', () => {
  const html = `
    <meta property="og:image" content="https://acme.ca/wp-content/uploads/hero.jpg">
    <img src="/wp-content/uploads/logo.png" alt="Acme">
    <img src="/img/team-300x200.jpg" srcset="/img/team-300x200.jpg 300w, /img/team.jpg 1200w" alt="Our team &amp; truck">
    <img data-src="https://cdn.acme.ca/roof.webp" src="data:image/gif;base64,R0lG" alt="Roof">
    <img src="/img/brand-mark.png" alt="Acme logo, white"><img src="/icons/phone.svg"><img src="/img/tiny.jpg" width="40" height="40">
    <img src="https://acme.ca/wp-content/uploads/hero.jpg?ver=2">
    <div style="background-image: url('/img/bg.jpg')"></div>`
  assert.deepEqual(imagesIn(html, 'https://acme.ca/roofing'), [
    { url: 'https://acme.ca/wp-content/uploads/hero.jpg', alt: null },
    { url: 'https://acme.ca/img/team.jpg', alt: 'Our team & truck' },
    { url: 'https://cdn.acme.ca/roof.webp', alt: 'Roof' },
    { url: 'https://acme.ca/img/bg.jpg', alt: null },
  ])
})

test('a live blog’s own photos: not related-post cards, the author box or the footer', async () => {
  const { articleImages } = await import('../src/lib/liveImages')
  const html = `<html><head><meta property="og:image" content="https://fx.ca/up/main.webp"></head><body>
    <div class="elementor-widget-theme-post-content"><p>${'Text. '.repeat(200)}</p><img src="/up/inside.jpg" alt="On set"></div>
    <div class="author-box"><img src="/up/jaden.jpg"></div>
    <div class="elementor-posts-container"><article class="elementor-post post-1"><img src="/up/other-blog.webp"></article></div>
    <footer><img src="/up/footer.jpg"></footer></body></html>`
  assert.deepEqual(articleImages(html, 'https://fx.ca/blog/a/').map((i) => i.url), ['https://fx.ca/up/main.webp', 'https://fx.ca/up/inside.jpg'])
})
