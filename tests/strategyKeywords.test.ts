// Reading keywords out of a strategy's Markdown tables (src/lib/strategyKeywords.ts), for the Plan page's "From strategy".
// Plain module, no database.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { intentOf, kindOf, monthOf, strategyKeywords } from '../src/lib/strategyKeywords'

const bank = { title: 'Phase 7: Website Keywords (Cleaned)', body: `Intro.

### Commercial keywords

| # | Keyword | Intent | Est. Volume | Difficulty | Target Page |
|---|---|---|---|---|---|
| 1 | **kitchen renovation toronto** | Commercial | 2,400 | 31 | /services/kitchens/ |
| 2 | bathroom remodel toronto | Transactional | 880 | — | /services/bathrooms/ |
| 3 | n/a | | | | |
` }
const map = { title: 'Phase 9: Keyword-to-URL Map', body: `| # | URL Slug | Page Title | Primary Keyword | Vol | KD | Priority |
|---|---|---|---|---|---|---|
| 1 | /services/kitchens/ | Kitchen Renovations in Toronto | kitchen renovation toronto | 2400 | 31 | 1 |
| 2 | /location/etobicoke/ | Renovations in Etobicoke | renovations etobicoke | 320 | 12 | 2 |
` }
const blogs = { title: 'Phase 13: Blog Topics', body: `| # | Title | Focus Keyword | Funnel Stage |
|---|---|---|---|
| 1 | How Much Does a Kitchen Reno Cost? | kitchen renovation cost | MOFU |
| 2 | Tile Ideas | bathroom tile ideas | Awareness |
` }
const calendar = { title: 'Phase 14: Content Calendar', body: `Month 1 = January 2027.

| Month | Week | Content Piece | Type | Template | Priority | Primary Keyword |
|---|---|---|---|---|---|---|
| January | 1 | #1 /services/kitchens/ (live): Kitchen Renovations in Toronto | Service Page | Service | 1 | kitchen renovation toronto |
| January | 2 | #7 /blog/kitchen-renovation-cost/: How Much Does a Kitchen Reno Cost? | Blog Post | Blog | 2 | kitchen renovation cost |
| February | 1 | /location/etobicoke/: Renovations in Etobicoke | Location Page | Location | 2 | renovations etobicoke |
` }
const skipped = [
  { title: 'Phase 11: GMB Keywords', body: `| GMB Keyword | Placement |\n|---|---|\n| renovations near me | Services |\n` },
  { title: 'Phase 4: Competitors', body: `| Keyword | Competitor Ranking |\n|---|---|\n| home builder toronto | 3 |\n` },
  { title: 'Phase 8: Removed', body: `| Keyword | Reason removed |\n|---|---|\n| cheap reno | off brand |\n` },
]

describe('strategy keywords', () => {
  const all = strategyKeywords([bank, map, blogs, calendar, ...skipped], '2026-12-01')
  const by = (k: string) => all.find((x) => x.keyword === k)!

  test('every keyword once, from every table, skipping the ones that aren’t content', () => {
    assert.deepEqual(all.map((x) => x.keyword).sort(), ['bathroom remodel toronto', 'bathroom tile ideas', 'kitchen renovation cost', 'kitchen renovation toronto', 'renovations etobicoke'])
    assert.deepEqual(by('kitchen renovation toronto').sources, [bank.title, map.title, calendar.title])
  })

  test('what the tables say is merged: title, path, numbers, type, intent, live', () => {
    const k = by('kitchen renovation toronto')
    assert.equal(k.title, 'Kitchen Renovations in Toronto')
    assert.equal(k.path, '/services/kitchens/')
    assert.equal(k.volume, 2400); assert.equal(k.kd, 31); assert.equal(k.priority, '1')
    assert.equal(k.kind, 'service'); assert.equal(k.intent, 'commercial'); assert.equal(k.live, true)
    assert.equal(by('bathroom remodel toronto').kd, null)
    assert.equal(by('bathroom remodel toronto').intent, 'transactional')
  })

  test('blogs from the blog topics, with their funnel stage as the intent', () => {
    assert.equal(by('kitchen renovation cost').kind, 'blog')
    assert.equal(by('kitchen renovation cost').intent, 'commercial')
    assert.equal(by('kitchen renovation cost').path, '/blog/kitchen-renovation-cost/')
    assert.equal(by('bathroom tile ideas').intent, 'informational')
    assert.equal(by('renovations etobicoke').kind, 'location')
  })

  test('the calendar puts each in its month, from “Month 1 = January 2027”', () => {
    assert.equal(by('kitchen renovation toronto').month, '2027-01-01')
    assert.equal(by('kitchen renovation cost').month, '2027-01-01')
    assert.equal(by('renovations etobicoke').month, '2027-02-01')
    assert.equal(by('bathroom tile ideas').month, null)
  })

  test('month cells in their other forms', () => {
    assert.equal(monthOf('Month 3', '2026-10-01', '2026-12-01'), '2026-12-01')
    assert.equal(monthOf('Month 4', '2026-10-01', '2026-12-01'), '2027-01-01')
    assert.equal(monthOf('Month 1 (Oct 2026)', null, '2026-12-01'), '2026-10-01')
    assert.equal(monthOf('March', null, '2026-12-01'), '2027-03-01') // no year: the next March
    assert.equal(monthOf('December', null, '2026-12-01'), '2026-12-01')
    assert.equal(monthOf('Topics 1, 2', null, '2026-12-01'), null)
  })

  test('types and intents from their cells', () => {
    assert.equal(kindOf('Blog Post'), 'blog')
    assert.equal(kindOf('Industry page'), 'industry')
    assert.equal(kindOf('', '/blogs/x/'), 'blog')
    assert.equal(kindOf('', '/about/'), null)
    assert.equal(intentOf('Informational'), 'informational')
    assert.equal(intentOf('BOFU'), 'transactional')
    assert.equal(intentOf(''), null)
  })
})

// a strategy copied from Google Docs (SOVA's layout): empty header rows, ":-:" separators, months in a roadmap's Priority
describe('Google Docs tables', () => {
  const map = { title: 'Phase 9: Keyword Research & Keyword-to-URL Map', body: `## **B2B URLs**

|  |  |  |  |
| :-: | :-: | :-: | :-: |
| Target URL | Type | Primary Keyword | Vol |
| /pages/wholesale (live) | B2B Page | wholesale candles canada | 90 |
| /pages/toronto-soy-candles | Location Page | corporate gifts toronto | 40 |
` }
  const roadmap = { title: 'Phase 10: New Money Pages & Priority Build Roadmap', body: `|  |  |  |
| :-: | :-: | :-: |
| Priority | New URL | Primary Keyword |
| 1 (Month 1) | /pages/custom-branded-candles | branded candles |
| 5 (Month 3) | /pages/toronto-soy-candles | corporate gifts toronto |
| 9 (Month 4+) | /blogs/news/how-to-fix-candle-tunneling | how to fix candle tunneling |
` }
  const ks = strategyKeywords([map, roadmap], '2027-01-01')
  const by = (kw: string) => ks.find((k) => k.keyword === kw)!

  test('reads the real headings from the first row', () => {
    assert.equal(ks.length, 4)
    assert.equal(by('wholesale candles canada').live, true)
    assert.equal(by('corporate gifts toronto').kind, 'location')
    assert.equal(by('wholesale candles canada').kind, null) // "B2B Page": the team picks the type
  })
  test('months from the Priority cell, Month 1 being the strategy’s own month', () => {
    assert.equal(by('branded candles').month, '2027-01-01')
    assert.equal(by('corporate gifts toronto').month, '2027-03-01')
    assert.equal(by('how to fix candle tunneling').month, '2027-04-01')
    assert.equal(by('how to fix candle tunneling').kind, 'blog')
  })
})
