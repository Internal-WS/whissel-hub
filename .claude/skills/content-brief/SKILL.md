---
name: content-brief
description: "Generate a CA-quality, writer-ready content brief for any blog post or money page (service pages, location pages, landing pages) for Whissel Strategies clients. Automatically chains seo-content-brief (keyword + SERP intelligence), ai-content-creation (AEO/GEO structure and rules), and the Whissel content standards into a single deliverable the writer can execute without asking any questions. Trigger this skill whenever the user says \"content brief\", \"blog brief\", \"money page brief\", \"service page brief\", \"location page brief\", \"create a brief for\", \"write me a brief\", or provides a client + keyword and asks for a brief or an outline. Always use this skill — never build a content brief from scratch without it. Works for any Whissel client or industry.\n"
---

# Content Brief — Whissel Strategies

Produce a complete, CA-quality content brief that a writer can execute immediately without needing to ask any follow-up questions. Chains:

- **seo-content-brief** — keyword intelligence, SERP teardown, competitor gaps, internal linking
- **ai-content-creation** — AEO/GEO content structure, absolute rules, E-E-A-T signals
- **Whissel content standards** — tone, linking rules, banned words, saving to the Whissel Hub

---

## Prerequisites

Before starting, confirm you have:

1. **Client / target domain** — e.g. `galaxyplumbing.ca` or "Galaxy Plumbing"
2. **Content type** — one of: `blog` | `service-page` | `location-page` | `landing-page`
3. **Target keyword or topic** — e.g. "emergency plumber Toronto" or "water heater replacement cost"
4. **Target market / country** — default `ca` (Canada) unless stated otherwise

If content type is not specified, detect from the keyword intent:
- Informational / question → `blog`
- Commercial / transactional → `service-page` or `landing-page`
- City or region modifier → `location-page`

---

## Phase 1 — Intelligence Gathering

Work through these steps sequentially. Do not skip or parallelize.

---

### Step 1: Load Client Context

Scan every available source in this order:

1. Project knowledge base files
2. Uploaded documents (PDF, DOCX, TXT, CSV, XML, XLSX)
3. Attached sitemaps or URL lists
4. Brand guidelines, tone documents, SOPs
5. Keyword research files and progress sheets

Extract and record the following **Brand Context Profile**:

```
Brand Name:         [exact approved form]
Domain:             [e.g. galaxyplumbing.ca]
Primary Location:   [city, province/state]
Core Services:      [full list]
Target Audience:    [extracted]
Tone of Voice:      [extracted or: Professional, Direct, Local]
Banned Words:       [from brand guidelines, + Whissel global bans below]
Primary CTAs:       [extracted or: "contact us", "get a free quote", "call us"]
Internal URLs:      [from sitemap or crawl — VERBATIM ONLY]
```

**Whissel Global Banned Words (always apply, no exceptions):**
`page`, `FAQ` (in anchor text), `section`, `form`, `overview`, `book`, `book online`, `book now`, em dashes (`—`)

If no sitemap is attached, fetch `{domain}/sitemap.xml` or `{domain}/sitemap_index.xml` using WebFetch and extract all URLs into the Approved URL List.

> ⚠️ STOP: No internal URL may appear in the brief or final content unless it exists verbatim in the Approved URL List.

---

### Step 2: Keyword + SERP Intelligence

> This phase follows the `seo-content-brief` process. Read that skill for the full API call details if the MCP is connected.

**2a. Domain Overview**
- Pull organic traffic, top countries, and top 100 keywords for the client domain.

**2b. Competitor Discovery**
- Identify top 5 organic competitors by shared keyword overlap.
- Note positioning angle for each.

**2c. Keyword Gap**
- Pull keywords competitors rank for that the client does not.
- Filter: volume > 200/mo (Canada), KD < 50.
- If the user supplied a target keyword, validate it against gap data and proceed.

**2d. SERP Deep-Dive for Target Keyword**
- Top 10 organic results + SERP features (AIO, PAA, Featured Snippet, Video).
- Related keywords, similar keywords, question keywords (People Also Ask).
- AI Overview data: who is cited, what patterns characterise those sources.

**2e. Top 3 Content Teardown**
- WebFetch the top 3 ranking URLs.
- Extract: H1/H2/H3 spine, word count, shared subtopics, gaps, formatting patterns.
- If Firecrawl is available: pull `<title>` length, meta description length, og tags, JSON-LD schema types, byline structure.

**2f. Template Classification**
Classify against these 8 templates. Pick one based on SERP majority page type:

| Template | Trigger signals |
|---|---|
| `ultimate-guide` | Broad informational, 2,000+ word results, comprehensive coverage |
| `how-to` | Process-based, numbered steps dominate, "how to" in PAA |
| `listicle` | "best X", "top X", numbered list SERP majority |
| `explainer` | "what is", "what does", definitional intent |
| `comparison` | "X vs Y", "X alternative" |
| `review` | Single product/service evaluation |
| `best-of` | Local "best plumber near me", "best X in [city]" |
| `landing-page` | Commercial intent, conversion-focused, CTA-heavy SERP |

If SERP is split across types, classify as `MIXED` and document the hybrid rationale.

**2g. Internal Linking Plan**
- From the Approved URL List, identify 3–10 pages topically adjacent to the target keyword.
- Assign: source URL, proposed anchor text (no banned words), target section in the new content.

---

## Phase 2 — Content Structure

Based on template classification and content type, assign the correct structure:

### Blog Post Structure

```
[SEO Meta Block]
H1: [Answers the core question — max 65 chars — NOT a question]
TLDR: [3–5 bullet summary — placed immediately after H1]
H2: [Question phrasing — what the reader is searching] x 4–6 sections
FAQ section: [5–7 questions as H3, phrased as AI search queries]
Key Takeaways: [5–7 bullets — placed after FAQ]
Wrap-up H2: [custom heading — never use "Conclusion"]
Final CTA
Schema Recommendations
Entity Summary Table
```

### Service Page Structure

```
[SEO Meta Block]
H1: [Service + Location — max 65 chars]
Short Definition: [2–3 sentence direct answer — placed immediately after H1]
H2: What Is [Service]? [question form]
H2: How [Service] Works / What to Expect
H2: Why Choose [Brand] for [Service]
H2: Common [Service] Problems We Solve
H2: Pricing / What Affects Cost (if applicable)
FAQ section: [5–7 H3s as AI queries]
Wrap-up H2
Final CTA
Schema Recommendations
Entity Summary Table
```

### Location Page Structure

```
[SEO Meta Block]
H1: [Service] in [City] — max 65 chars
Introduction: [2–3 sentences — NOT a TLDR, NOT a short definition — paragraph intro]
H2: [Service] Services in [City]
H2: Areas We Serve in [City]
H2: Why [City] Residents Choose [Brand]
H2: Common [Service] Needs in [City]
FAQ section: [5–7 H3s as AI queries]
Wrap-up H2
Final CTA
Schema Recommendations
Entity Summary Table
```

### Landing Page Structure

```
[SEO Meta Block]
H1: [Core Value Proposition — max 65 chars]
Hero: [2–3 sentence hook + primary CTA — placed immediately after H1]
H2: What You Get
H2: How It Works
H2: Who This Is For
H2: Why [Brand]
H2: What Our Clients Say (if testimonials available)
FAQ section: [3–5 H3s]
Final CTA
Schema Recommendations
Entity Summary Table
```

---

## Phase 3 — Brief Output

Generate the brief as a Markdown document. It must be 100% self-contained — the writer should not need to open any other file.

```markdown
# Content Brief: {Proposed Title}

**Client:** {Brand Name}
**Content Type:** {blog | service-page | location-page | landing-page}
**Template:** {template name}
**Why this template:** {one sentence grounded in SERP data}
**Date:** {YYYY-MM-DD}
**Status:** Ready for Writer

---

## SEO Targets

| Field | Value |
|---|---|
| Primary Keyword | {kw} ({volume}/mo, KD {kd}) |
| Secondary Keywords | {kw1}, {kw2}, {kw3} |
| Search Intent | {informational / commercial / local} |
| Target Word Count | {floor}–{ceiling} words |
| AI Overview Present? | {Yes / No} |
| AIO Brands Cited | {brand1, brand2, brand3 or "none detected"} |

---

## Title Options (choose one)

1. {Option 1}
2. {Option 2}
3. {Option 3}

## Proposed H1

{Exact H1 text — max 65 chars — not a question}

## Meta Title (max 60 chars)

{Exact meta title — phrased as an AI search query}

## Meta Description (150–160 chars)

{Draft meta description — includes primary keyword}

## Slug

`{proposed-url-slug}`

---

## Content Structure

### H1: {proposed H1}

> **Opening Element:** {TLDR bullets for blog / Short Definition for service / Intro para for location / Hero for landing}

#### H2: {Section 1 — question form}
- **Cover:** {2–4 bullets of what this section must include}
- **Word target:** {n} words
- **Internal link:** [{anchor text}]({approved URL}) — place in {position: opening / closing sentence}
- **External link (blog only):** [{anchor text}]({.gov/.edu/authority URL})
- **AEO note:** {what AI systems expect to extract from this section}

#### H2: {Section 2}
...repeat for each section...

#### FAQ Section
List 5–7 questions as H3s. Each must be phrased as an AI search query. Each answer: 2–4 sentences, 1 internal link on approved anchor text.

| H3 Question | Internal Link Anchor | Target URL |
|---|---|---|
| {question 1} | {anchor} | {url} |
| {question 2} | {anchor} | {url} |

---

## Gaps the Top 3 Miss

- {Gap 1 — cite which competitor misses it and why}
- {Gap 2}
- {Gap 3}

---

## Top 3 Competitors — On-Page Benchmark

| Signal | Winner 1 | Winner 2 | Winner 3 | Target |
|---|---|---|---|---|
| Word count | {n} | {n} | {n} | {range} |
| `<title>` length | {n} | {n} | {n} | {60} |
| Meta desc length | {n} | {n} | {n} | {150–160} |
| JSON-LD types | {…} | {…} | {…} | {required} |
| Byline present | {✓/✗} | {✓/✗} | {✓/✗} | {yes/no} |

---

## Internal Linking Plan

| Existing Page to Link From | Anchor Text | Target Section in New Content |
|---|---|---|
| {url} | {anchor — no banned words} | {H2 or FAQ} |

Link count target by content type:
- Blog: 3–5 internal + 3–5 external (gov/edu only)
- Service / Location: 6–8 internal, 0 external
- Landing Page: 4–6 internal, 0 external

---

## AI Search Angle

- AI Overview present for this keyword: {Yes / No}
- LLMs currently cite: {brands or "none detected"}
- To earn citations, the article must:
  - {Specific action 1 — e.g., include a cost comparison table}
  - {Specific action 2 — e.g., cite a regulatory body or standard}
  - {Specific action 3 — e.g., add a structured FAQ with direct answers}

---

## E-E-A-T Requirements

- [ ] Brand name clearly attributed in opening section
- [ ] Named entities (minimum 5 per 1,000 words) woven into body
- [ ] YMYL disclaimer in opening if industry is Legal / Medical / Finance
- [ ] No specific outcome promises
- [ ] No visible author byline placeholder or last-reviewed date placeholder
- [ ] All cited statistics linked to primary sources

---

## Schema Recommendations

- {Primary schema type — e.g., BlogPosting, Service, FAQPage, LocalBusiness}
- FAQPage (always include when FAQ section present)
- BreadcrumbList (always include for service and location pages)

---

## Tone and Voice Guidance

- Tone: {from brand context profile}
- Vocabulary level: {plain / technical / industry-specific}
- POV: {first-person plural "we" for brand / second-person "you" for reader}
- Avoid: {Whissel global banned words + any brand-specific banned words}

---

## Deliverables Checklist (for writer)

- [ ] Word count within target range
- [ ] H1 max 65 characters
- [ ] Every H2 phrased as a natural question
- [ ] TLDR / Short Definition / Intro / Hero present (correct opening for content type)
- [ ] All internal URLs from the Approved URL List only
- [ ] 0 raw URLs visible in content body
- [ ] 0 em dashes
- [ ] 0 banned words (page, FAQ in anchor, section, form, overview, book/book online)
- [ ] Entity Summary and Schema Recommendations saved as team notes, not in the article
- [ ] Article saved to the hub deliverable as Markdown (H1, meta title, meta description and slug in their own fields)
- [ ] Key Takeaways present (blog only)
- [ ] FAQ answered with exactly 1 internal link each

---

## Traffic Potential

- Conservative estimate: ~{n}/mo at position 5
- Target estimate: ~{n}/mo at position 1–3
- Source: SE Ranking keyword data

---

## Raw Evidence Files

- evidence/01-domain-overview.md
- evidence/02-competitors.md
- evidence/03-keyword-gaps.md
- evidence/04-serp-and-keywords.md
- evidence/05-content-teardown.md
- evidence/06-internal-links.md
```

---

## Phase 4 — File Delivery

Save the brief to:

```
/mnt/user-data/outputs/
  content-brief-{client-slug}-{keyword-slug}-{YYYYMMDD}.md
  evidence/
    01-domain-overview.md
    02-competitors.md
    03-keyword-gaps.md
    04-serp-and-keywords.md
    05-content-teardown.md
    06-internal-links.md
```

Present the primary brief file to the user using `present_files`. The writer should not need to open any evidence files.

---

## Absolute Rules (inherited from ai-content-creation — always apply)

These are enforced at brief stage so the writer never has to be corrected:

| Rule | Requirement |
|---|---|
| A | No internal URL unless it exists verbatim in the Approved URL List |
| B | No raw URL visible in content body — every URL on anchor text only |
| C | Banned words never appear anywhere: page, FAQ (anchor), section, form, overview, book/book now |
| D | Every CTA must contain an internal link to contact or booking URL |
| E | No em dashes anywhere |
| F | Content type and keyword confirmed before writing begins |
| J | Internal link count: Blog 3–5, Service/Location 6–8, Landing 4–6 |
| K | AEO/GEO: answer-first paragraphs, query-mirrored H2s, entity coverage, self-contained sections |
| L | H2 headings phrased as natural questions |
| M | Opening element correct for content type (TLDR / Short Definition / Intro / Hero) |
| N | Entity Summary Table at end (min 5 named entities per 1,000 words) |
| P | Cannibalization conflict halts brief — report to user and resolve before proceeding |
| Q | No raw phone numbers visible anywhere |
| R | No raw website domain visible anywhere |

---

## Tips

- If no keyword is provided, run the keyword gap step first and surface the top 3 opportunities for the user to choose from.
- Always fetch the live sitemap from the client domain before building the Approved URL List — don't rely only on attached files.
- Canada-market default: use `ca` as the market parameter for all SE Ranking calls unless the user specifies otherwise.
- If AI Overviews are present for the keyword, the AI Search Angle section is mandatory — do not mark it as optional.
- If the SERP top-10 has mixed page types, use `MIXED` template and explain the hybrid rationale.
- Do not hallucinate keyword difficulty or volume. Mark any unknown field as `unknown` in the brief rather than guessing.
- Word count floors by content type: Blog 1,200–2,500 | Service Page 800–1,500 | Location Page 700–1,200 | Landing Page 600–1,000.
