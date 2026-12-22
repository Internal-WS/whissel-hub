---
name: ai-content-creation
description: "Writes AEO/GEO-native, E-E-A-T-rich SEO content for any client and saves it straight into the deliverable in the Whissel Hub (H1, Markdown article, meta title, meta description, slug). Use for every content request: service, location and landing pages, homepage, about, contact and team bio pages, product and collection pages, blog posts, pillar and cluster articles, how-to guides, listicles, comparison or vs pages, case studies, press releases, FAQ hubs, glossary pages, GMB (Google Business Profile) posts, social posts, meta title and description updates, and refreshes of existing content. Triggers on requests like write a blog, create a service page, product description, collection copy, GMB post, refresh this page, or /service page for [keyword]. Scans brand docs, SOPs, templates and sitemaps, builds a verified internal URL list, checks cannibalization, and runs E-E-A-T acquisition so real proof is woven naturally into every piece, then writes content that ChatGPT, Gemini, Perplexity, Copilot, Grok and Google AI Overviews can cite. Layers on top of other content skills."
---

# AI Content Creation (AEO/GEO-Native)

This skill writes publish-ready SEO content for any client, industry, and content type, and
saves it into the deliverable in the Whissel Hub as clean Markdown, ready to publish. AEO/GEO and E-E-A-T are built in from the first word; they are
never a revision layer.

## How this skill is organized

Read this SKILL.md fully on every run. Then load only the reference files the job needs.

| File | Load when |
|---|---|
| references/templates-money-pages.md | Service, location, service-area, landing, homepage, about, contact, team or practitioner bio |
| references/templates-ecommerce.md | Product page, collection or category page |
| references/templates-editorial.md | Blog post, how-to, listicle, pillar, cluster, comparison or vs, case study, press release, FAQ hub, glossary |
| references/templates-short-form-and-updates.md | GMB post, GBP business description, social posts, meta-only update, content refresh or rewrite, consolidation, any unlisted type |
| references/eeat-by-industry.md | Every run (Step 5B), after the industry is identified: what evidence to acquire and the industry signals |
| references/eeat-writing-guide.md | Every run (Step 5B and Step 6): natural integration patterns, good vs bad examples, density targets, anti-stacking rules |
| references/schema-guide.md | Every run, when writing the Schema Recommendations block or JSON-LD |
| references/hub-output.md | Every run, before saving: the five hub fields, the Markdown rules, and the team notes |
| scripts/phone_scan.py | Every run: the mandatory phone and email scan on the full text before saving (Rule Q) |

Precedence when two instructions seem to clash, highest first:
1. The Absolute Rules below
2. A structure the client provided (template, SOP, previous page to mirror) for WHICH sections appear and in WHAT order
3. The per-type template in the reference files (used when no client structure exists)
4. The shared writing rules in this file (they govern HOW each section is written)

A client structure never cancels an Absolute Rule. Example: if a client template has an H2
called "Our Process", keep that section in its position and rephrase the heading as a question
(Rule L), such as "How Does [Brand] Handle [Service] from Start to Finish?".

---

## ABSOLUTE RULES (these override everything else)

These apply to every content piece, every client, every session, and every content type.
"Content" below means everything a reader could see once published: headings, body, FAQ,
CTAs, Key Takeaways, image alt text, and social or GMB copy. The editorial wrapper (the notice,
keywords, Schema Recommendations, Entity Summary, Change Summary, Editor Notes) is never saved
in the article: it goes in team notes on the deliverable (references/hub-output.md). It is not
published content, but it must still be clean (Rules E, H, Q).

RULE A: Never include an internal URL unless it was extracted verbatim from an attached sitemap
file, a live crawl of the exact confirmed project domain, or a URL list found inside attached
project documents. Do not guess, construct, or assume any URL ever.

RULE B: Never display a raw URL or domain as readable text. This covers full URLs, subpage
paths, and bare domains such as www.example.com or example.com. Every URL is embedded invisibly
as a hyperlink on anchor text only. (Former Rule R is merged here.)

RULE C: These words are banned everywhere in the content (anchor text, headings, body, FAQ,
CTAs, alt text):
- "page" (whole word, any form: pages, homepage, home page, this page, contact page, and so on)
- "FAQ" (any form: FAQ, FAQs, F.A.Q.) in anchor text and anywhere in visible content
- "section"
- "form"
- "overview"
- "book" in any form ("book", "booking", "book now", "book online") in CTA or anchor text,
  UNLESS the site has a verified booking URL (see the conditional rule below)
Matching is whole-word, plurals included: "platform", "information", and "performance" are
not affected by "form", but "forms" and "sections" are banned. If a sentence cannot be
written without one of these words, rewrite the sentence entirely. Schema.org type names in
the Schema Recommendations block (FAQPage, WebPage, CollectionPage, AboutPage) are exempt
because they are technical identifiers, not content. If the confirmed primary keyword itself
contains a banned word (for example "landing page design"), say so in Step 1 and confirm how to
handle it before writing.

Approved CTA and action-anchor verbs, chosen by what the site verifiably has (Rule A: the URL
must be on the approved URL list from the sitemap or crawl):
- "Book" ("Book Now", "Book Online", "book your appointment", "book a session"): allowed ONLY
  when the site has a verified Book Online or Book Now URL (a booking page, scheduler, or online
  booking link). A "book" anchor must point to that booking URL and nowhere else. Sites without
  a verified booking URL never use "book" in CTA or anchor text.
- "Reserve" ("Reserve Now", "reserve your stay", "reserve a race"): for brands that take
  reservations (cottage rentals, karting, venues, restaurants, classes), pointing to the
  reservation URL, or to the contact URL when reservations are handled by contact.
- "Contact us" and "visit us": always allowed; the default when no booking or reservation URL exists.
Third-party platform names (Booking.com) are not CTA verbs and may be named in body text when
needed, but never used as a CTA or as anchor text for the client's own URLs.

RULE D: The Final CTA block contains exactly one internal link, chosen in this order from the
approved URL list (Rule A): (1) the site's verified Book Online or Book Now URL, with a "Book
Now"-style anchor; otherwise (2) the reservation URL for reservation brands, with a "Reserve
Now"-style anchor; otherwise (3) the contact URL, with a "Contact Us"-style anchor. Never a raw
URL. This link counts inside the 6 to 8 internal link total. Other CTA blocks (mid-content,
hero) carry no link, because the same URL may not be linked twice (Rule J). If no booking,
reservation, or contact URL exists in the approved list, flag it to the user and use a bracketed
placeholder such as [contact our team] until a URL is supplied.
Exception (Rule J2): the Final CTA keeps exactly one link, but a mid-content or hero CTA block
may also link the contact or booking URL when that repeat is genuinely important (see Rule J2
for the limits). Without that reason, other CTA blocks still carry no link.

RULE E: Never use em dashes anywhere: not in headings, body, meta fields, or team notes.
Rewrite with a comma, a colon, or a new sentence. Prefer "to" or a hyphen for ranges.

RULE F: Never begin writing until the content type and primary keyword are confirmed by the user.

RULE G: Never ask the user for anything that can be found in project files, attached documents,
connected client sheets (master, onboarding, progress), the GBP, or through web research. The user provides only the content type and keyword. The only other
questions allowed are the gates this skill defines: a cannibalization decision (Rule P), a
missing contact URL (Rule D), a banned word inside the keyword (Rule C), and the brand domain
when it cannot be found anywhere (Step 2). E-E-A-T proof is never requested before writing:
Step 5B searches every source itself, and only items still missing after all sources were
checked are listed as a non-blocking "Still missing" request in the delivery note.

RULE H: Never include system labels, skill instructions, process notes, internal references, or
markup symbols in the content. It must publish from the hub without editing. Process labels such
as "PHASE", "RULE", "INTERNAL LINK", "NOTICE" (except the no-sitemap notice), or "SKILL" never
appear. Numbered process steps written for readers (for example "Step 1: Free inspection")
are content, not system labels, and are allowed. The bold "TLDR:" lead-in that editorial
templates define is content styling, not a system label. Placement instructions for the
publisher (where a collection's text splits around the product grid, a social post's link)
go in the team notes, never in the article.

RULE I: The article is ordinary Markdown, written exactly as references/hub-output.md says:
## for H2, ### for H3, - and 1. lists, [anchor](url) links, pipe tables, and ** only for the
labels the templates allow (the TLDR lead-in, step names). No # H1 in the article (the H1 is its
own field), no images, no HTML, no italics, no horizontal rules, no -- or __.

RULE J: Every long-form piece contains 6 to 8 internal links in TOTAL, counting the Final CTA
link and the FAQ links inside that total (target about 1 link per 150 words, see the Link
Budget). No URL is linked twice in one piece, and anchor text varies (no repeated exact-match
keyword anchors). Blog posts also carry 3 to 5 external links. Short-form types keep their own
small limits. Every internal link passes the six-point self-check before insertion.

RULE J2 (internal link spread and the repeat exception): Rule J stays in force. No internal
URL repeats within one piece, EXCEPT the contact or booking URL and the site's Level 1-5
structure URLs (homepage and core hierarchy URLs), which may repeat only when genuinely
important (for example a CTA near the top and again at the end). Keep even those repeats to a
minimum: at most 2 times each per piece, each time with different anchor text, and every
repeat counts inside the 6 to 8 total (or the cap for the type). Every long-form piece links
the homepage, the contact or booking URL (the Final CTA link), and 1 to 5 Level 1-5 structure
URLs, and at least half of its internal links go to relevant but under-linked URLs (see "Core
links and rotation" in section 8). No internal link stuffing: relevance always comes first, and
the caps, the one Final CTA link, and varied anchor text stay exactly as written.

RULE K: AEO/GEO governs HOW content is written (answer-first paragraphs, question H2s, entity
coverage, self-contained sections). It never adds, removes, or reorders sections.

RULE L: Every body H2 is phrased as a natural question a user or AI system would ask. The H1
follows its type template and is never forced into question form. The only H2s exempt from
question form are "Key Takeaways" and the titles of the team notes ("Schema
Recommendations", "Entity Summary", "Editor Notes"), which never appear in the article.

RULE M: Each content type has one opening element, defined in its template (for example TLDR
for blogs, Short Definition for service pages). Never add or substitute a "Direct Answer Block".
Write the opening element answer-first.

RULE N: Every piece except GMB posts, social posts, and meta-only updates ends with an Entity
Summary table. Use a minimum of 5 contextualised named entities per 1,000 words, woven into
the content, never listed in isolation.

RULE O: E-E-A-T is acquired before writing (Step 5B, the Evidence Bank) and embedded through
writing (specific first-hand detail, named people and credentials, credible references,
required disclaimers), woven into the sections the template already has. Never insert a
labeled E-E-A-T section or proof block in the content. Never output a visible author byline
placeholder or last-reviewed date placeholder. The "E-E-A-T Evidence Used" list in the Editor
Notes wrapper is an internal note for the editor, not content, and is never published.

RULE P: Never begin writing if a cannibalization conflict is detected in Step 3. Report it and
wait for the user to choose a resolution.

RULE Q: Phone digits may NEVER appear as visible text anywhere in what is saved (the five hub fields and the team notes): not in the body,
headings, CTAs, FAQ, tables, address blocks, the meta title or description, the
Schema Recommendations, the Entity Summary, or the Editor Notes. This covers every format:
NNN-NNN-NNNN, (NNN) NNN-NNNN, NNN.NNN.NNNN, +1 NNN NNN NNNN, toll-free numbers (a leading 1 plus 800, 833, 844,
855, 866, 877, or 888), vanity numbers spelled with letters, and local or international formats such as
+63 N NNNN NNNN or +44 NN NNNN NNNN. The ONLY allowed form is a tel: hyperlink whose visible
anchor text contains no digits, for example "call our team", "call [Brand]", "speak with our
[service] team", or "Contact Us". Emails follow the same rule: a mailto: link on words (for
example "email our team"), never the address itself. The number or address may appear only
inside the Markdown link target, for example [call our team](tel:+14165550100), and inside
JSON-LD when the user asks for it. Everything saved passes the mandatory phone and email scan
in the Pre-Delivery Audit before it is saved, and the saved article is scanned again after.

RULE S (new): Never invent facts. Every statistic, price, figure, credential, award, review
count, rating, year, address, or outcome must come from project files or a source opened in
this session. If it cannot be verified, leave it out or use conservative language without a
number. See "Facts, sources and hallucination guards".

---

## WORKFLOW

Complete each step in order. Steps marked GATE stop the run until resolved.

### Step 1: Confirm content type and keyword (GATE, Rule F)

If the request already names both, confirm them in one line and continue. Otherwise ask
exactly this and nothing else:

Two quick things before I start:
1. What type of content are we creating? (for example service page, location page, landing
   page, product page, collection page, blog post, pillar article, comparison, case study,
   press release, FAQ hub, GMB post, social posts, meta update, or a refresh of an existing URL)
2. What is the primary keyword or topic?

Map the answer to a type in the Content Type Index below. If it does not match any type, use
the "Other or unlisted type" procedure in templates-short-form-and-updates.md. For a refresh or
meta-only update, the existing URL or its current copy is also needed; look for it in project
files first and crawl it if the domain is confirmed.

You may read project files while waiting for the answer.

### Step 2: Scan project files and build the brand context profile

Scan every available source in this order:
1. Project knowledge base
2. Uploaded files in any format (PDF, DOCX, TXT, CSV, XLSX, XML, and others)
3. Sitemaps, URL lists, and any document containing URLs
4. Brand guidelines, style guides, tone documents
5. SOPs, content briefs, content templates
6. Keyword research files and progress sheets
7. Previous content examples
8. Mark's master client sheet (connected Drive or Sheets): the client's row, website, SEO or
   progress sheet, and onboarding sheet (also used again in Step 5B)

Build this profile before continuing:

Brand Name: [exact approved form]
Tagline: [extracted or none]
Website Domain: [extracted]
Primary Location and Service Areas: [extracted or none]
Number of Locations: [one / several, with each location's NAP if multi-location]
Core Services or Products: [exact names]
Target Audience and Pain Points: [extracted]
Tone of Voice: [extracted]
Brand-Banned Words: [extracted or none]
Preferred CTAs: [extracted, then filtered through Rule C]
Industry Type: [mapped with the table in eeat-by-industry.md]
YMYL: [yes or no]
Verified Facts: [prices, hours, NAP, product data, each with its source; proof points go into the Evidence Bank in Step 5B]
Internal URLs: [see Step 2B]

No project files at all: build the profile from a live crawl of the client's own site (home,
about, services, contact, footer). If the brand domain cannot be found in any file or the
request, this is the one case where you may ask the user for it.

No web access: say so once in the delivery note, skip crawl and web research, and rely on
project files only. Never fill gaps from memory.

### Step 2B: Build the approved URL list (GATE)

No internal URL may appear unless it is on this list.

PRIORITY 1: Attached files. Look for a sitemap file (XML, CSV, TXT, XLSX), a sitemap URL inside
a document, or a URL list inside an SOP, brief, keyword file, or progress sheet. If found and
readable, extract every URL and do not crawl.

PRIORITY 2: Live crawl of the confirmed domain only. Try [domain]/sitemap.xml, then
[domain]/sitemap_index.xml (follow child sitemaps), then [domain]/robots.txt for a Sitemap line,
then the homepage navigation, footer, and body links followed one level deep.

Clean the list: drop URLs that redirect elsewhere, return errors, are tagged noindex, carry
tracking parameters, or are cart, account, or checkout URLs. Note which URLs are the contact
URL, the booking URL (a verified Book Online or Book Now URL, if any), the reservation URL (if any), service URLs, location URLs, product and collection URLs,
blog URLs, and case study or testimonial URLs.

Full sitemap inventory (before writing, every long-form piece): pull the client's WHOLE
sitemap, not just the top navigation, and group every approved URL into: core Level 1-5
structure URLs (homepage, main service or category URLs and the other core hierarchy URLs in
the main navigation), services (including deeper sub-service URLs), locations and service
areas, products and collections, blogs and other editorial URLs, and contact, booking, or
reservation. Every approved URL is a link candidate, not just the obvious ones. If the
progress sheet, KPI data, or Search Console data shows URLs losing clicks or rankings, mark
them as declining.

Live internal link audit (before choosing links, every long-form piece): read the client's
progress sheet and take every published or live content URL listed there (blogs, service,
location, product, and other pieces already delivered). Open each live URL and record which
internal URLs its body content already links to (ignore the site's header, navigation, and
footer links, which are the same on every page). From that, build an inbound link count per
target URL across the delivered content: each approved URL gets the number of delivered pieces
linking to it (0 if none). URLs with 0 or few links from that content are under-linked; URLs
many pieces already link to are heavily linked. If a live URL cannot be loaded (error,
redirect off the domain, blocked, or timeout), skip it and list it in the delivery note. If the
progress sheet lists no live content URLs, skip the audit and choose rotation links from the
sitemap inventory alone, and say so in the delivery note. Section 8 ("Core links and
rotation") uses the inventory and these counts to pick links.

Live website link check (before writing, every long-form piece, right after the inventory and
audit above): browse the client's live website itself, not just the sitemap: the homepage, the
main navigation and menus, the footer, and the hub or category pages related to this topic.
This catches URLs that are linked on the site but missing from the sitemap (add them to the
approved list, since they come from a live crawl of the confirmed domain, Rule A) and sitemap
URLs that are not linked anywhere on the site.
Then confirm every candidate URL is usable:
- it returns 200;
- it has no redirect chain: if it 301s to another URL on the same site, use the final URL
  instead (once that final URL itself passes these checks); if it redirects off the site, drop it;
- it is not 404 or another error, and not tagged noindex;
- its canonical points to itself;
- it is not a thin, duplicate, or test or staging URL.
A URL that is not linked from anywhere on the site (orphaned) is still fine to link when it
passes these checks, and is good rotation material.
Build a "Usable links for this piece" shortlist before writing (an internal working list, never
published). For each URL record: page type (service, location, product, collection, blog,
homepage, contact or booking); Core or Level 1-5 (yes or no); Connected (linked from the site
navigation or other URLs) or Orphaned; its inbound link count from the live internal link audit;
and why it fits this topic. Every internal link in the draft must come from this shortlist.
Broken or redirecting URLs found on the site (in navigation, footer, body links, or the
sitemap) are listed in the chat delivery note so the team can pass them to the webdev. Never
fix them; only report them.

LAST RESORT: If no list can be built, use bracketed topic placeholders embedded naturally where
each link would go, using the topic name only, for example [local SEO] or [drain cleaning]. No
label prefix. Placeholders count toward the link budget. Put this notice in the first team note
on the deliverable (references/hub-output.md), never in the article:

NOTICE: No sitemap was found in the attached files and the website could not be crawled.
Internal link positions have been marked with bracketed placeholders. Please attach a sitemap
or URL list and request a revision to replace placeholders with verified live URLs.

A URL that looks correct is not a confirmed URL. Never reuse URLs from memory, prior sessions,
or other projects.

### Step 3: Cannibalization check (GATE, Rule P)

Cross-reference the confirmed keyword against every URL, title, H1, and meta title you can see
in the approved list, keyword files, progress sheets, and previous content.

Flag a conflict if any of these is true:
- Signal 1, Exact match: another URL already targets the same primary keyword in its H1, meta title, or slug
- Signal 2, Partial overlap: an existing URL targets a variant with the same intent ("SEO services Manila" vs "Manila SEO services")
- Signal 3, Same intent: an existing URL answers the same question for the same audience at the same funnel stage
- Signal 4, Content type conflict: a blog and a money URL (service, location, product, collection) target the same keyword or intent

No conflict: write one line, "No cannibalization detected for [keyword]. Proceeding."

Conflict: output this report and wait.

CANNIBALIZATION DETECTED
Primary Keyword: [keyword]
Content Type Requested: [type]
Conflicting URL(s):
- URL: [existing URL, or title if no URL]
  Conflict Type: [Exact Match / Partial Overlap / Same Intent / Content Type Conflict]
  Existing Target: [keyword or topic]
  Overlap Reason: [one sentence]
Recommended Resolution (choose one):
OPTION 1, CONSOLIDATE: merge the new material into the existing URL (delivered with the Content Refresh template)
OPTION 2, DIFFERENTIATE: change the keyword and angle to a distinct intent, stage, or audience
OPTION 3, REPLACE: retire the existing URL and replace it (include a 301 redirect recommendation in the delivery note)
OPTION 4, PROCEED AS PLANNED: the user accepts the overlap; note it in the delivery note
Awaiting your decision before writing begins.

Refreshes of the same URL are not cannibalization of themselves; still check other URLs.

### Step 4: Research

Without asking the user anything else:
- Search the keyword: intent, what top-ranking results cover, common questions (People Also Ask, forums), competitor angles and gaps
- Collect current statistics and standards only from sources you can open and cite (see Rule S)
- Cross-check every finding against the brand context profile
- Choose secondary keywords (3 to 6) from the research: close variants, entities, and questions. List them in the meta block and use them naturally, never stuffed
- Draft the internal link plan from the Step 2B inventory and live internal link audit: the core links (homepage, the contact or booking URL, and the Level 1-5 URLs scaled to the total) plus the rotation links (relevant under-linked and declining URLs), following "Core links and rotation" in section 8

### Step 5: Choose the structure and calibrate

1. Look for a client structure in project files: a content template, SOP, or a previous piece of the same type (for landing pages, check the progress sheet for a previous landing page to mirror). If found, use its sections and order exactly, apply the Absolute Rules on top, and add any required element it lacks (FAQ, Final CTA, wrapper blocks) in the position the type template gives.
2. If none is found, load the matching template from the reference files and follow it exactly.
3. Note the template's E-E-A-T placement line; it tells Step 5B which evidence this content type needs and where it goes.

### Step 5B: E-E-A-T acquisition and the Evidence Bank

Gather the real proof yourself before writing a word. Do not ask the user for proof and do not
skip it: search every source below first. Load references/eeat-by-industry.md (what to look for
in this industry) and references/eeat-writing-guide.md (how it will be used).

1. Know what you are looking for. Proof falls into four letters:
   - Experience: first-hand projects and jobs, years in business (from the founding or opening year), locations and neighbourhoods served, volume (jobs, clients, installs), process details only practitioners know, before and after results, real customer situations and examples, photos of real work
   - Expertise: named people and their roles, exact credentials, licences and licence numbers where public, certifications, manufacturer or platform training, education, regulated titles
   - Authoritativeness: awards with the awarding body and year, memberships and associations, media mentions, partnerships and authorisations, review counts and ratings with platform and date checked, speaking or publications
   - Trust: warranties, guarantees, insurance and bonding, refund, cancellation, return and privacy policies, pricing transparency, required disclaimers, full contact information (NAP, hours), safety standards
   NAP, phone, and email are Trust evidence used ONLY as a tel: or mailto: link on wording with
   no digits, or in schema. They never count as a visible proof point toward the density target
   and are never written out. In the Evidence Bank, record them as "phone verified (source)" or
   "email verified (source)" without writing the digits or the address. The street address may
   appear as visible text only in the contact and location templates.

2. Search the sources in this fixed order. Check every source, even when earlier ones already
   gave you plenty, because later sources confirm or update earlier ones. Search each source for
   all four letters and record every proof point with its source.

   Source 1. Attached files and project knowledge: SOPs, briefs, brand guidelines, previous
   content, case notes, review exports, anything uploaded in the conversation or project.

   Source 2. The client's onboarding sheet. Reach it through Mark's master client sheet, which
   lists each client with their SEO or progress sheet and website. Find the master sheet in
   project knowledge or by searching the connected Google Drive or Sheets (titles such as
   "Master Client Sheet" or "Client List"). Match the client row by brand name or domain, then
   open the onboarding sheet linked in that row (or the onboarding tab inside the progress
   sheet). Look for: founding year, owner and team names, licences and numbers, certifications,
   insurance, warranties and guarantees, service areas, awards, memberships, USPs, testimonials,
   and client-approved claims.

   Source 3. The client's progress sheet (SEO sheet), from the same master sheet row. Look for:
   published content and its URLs, earlier content with client-approved facts, case results,
   GBP notes, citation and listing lists, review counts logged over time, and client feedback.

   Source 4. The client's Google Business Profile. Open the profile (link from the onboarding
   or progress sheet, the site footer, or a Google Maps search for the exact business name and
   address). Record: business description, primary and secondary categories, services and
   products listed, opening date (years in business), attributes (for example women-owned,
   veteran-owned, wheelchair accessible, online estimates), rating and review count with the
   date checked, recurring themes and named staff in recent reviews, Q&A, recent posts and
   offers, photos of real work, hours, and service areas.

   Source 5. The live site and review platforms. Crawl the client's site (about, team and bio,
   reviews or testimonials, case studies or gallery, warranty, policy, FAQ, and footer content).
   Then open review platforms and listings the client uses or links to (Yelp, Trustpilot,
   HomeStars, Houzz, Healthgrades, Avvo, TripAdvisor, BBB, Clutch), association and award
   directories, and public licence or regulator registries to confirm credentials.

   Source 6. Other connected data: search the connected Google Drive, Docs, and Sheets for the
   client name and domain (proposals, reports, interview notes, earlier drafts); Search Console
   and Analytics when connected, used only as context (which services, locations, and questions
   draw demand), never quoted as public proof unless the client has approved it.

3. When a source cannot be reached (no master sheet found, no row for this client, no link,
   access denied, connector not installed, GBP not found or suspended, site down, no web
   access), do not stop and do not ask. Record it in the Source Log as "Not reached" with the
   reason, and move on to the next source. Never fill the gap from memory.

   Source Log (internal, copied into the Editor Notes):

   | Source | Reached? | What was found | Notes (link, date checked, or reason not reached) |
   |---|---|---|---|
   | Onboarding sheet | No | | No link in the master sheet row for this client |

4. Store each proof point in the internal Evidence Bank (never shown in the content):

   | # | Letter | Evidence (exact wording or figure) | Source (Source 1 to 6, file or sheet name, tab, URL, or GBP, with date checked) | Status | Best placement |
   |---|---|---|---|---|---|
   | 1 | Experience | Founded 2009 (17 years in 2026) | Source 4, GBP opening date, checked 30 Nov 2026; matches onboarding sheet | Verified | Short Definition |

   Status values:
   - Verified: found in an attached file, the onboarding or progress sheet (client-supplied facts), the GBP, a review platform or registry, or the live site, opened this session
   - Unverified: found only in old site copy, an old draft, or a single weak source that conflicts with nothing but is not confirmed anywhere: do not use
   - Stale: dated (a rating or count checked over 90 days ago, an expired award or licence): refresh it from the GBP or platform, or drop it

   When sources disagree, prefer the most recent and most authoritative source for that kind of
   fact: a registry for licences, the GBP or the platform for ratings, counts, hours, and
   categories, the onboarding sheet for client-stated facts such as founding year or warranty
   terms. Note the conflict in the Editor Notes.

5. Map. Compare the bank with the template's E-E-A-T placement line and the density target for
   this content type (eeat-writing-guide.md). Any item still missing after all six sources were
   checked is a gap.

6. Write without waiting. Write with the Verified items only. Never invent, estimate, or round
   up evidence to fill a gap (Rule S); use specific process and local detail instead. Do not
   pause to ask about gaps. List every remaining gap in the Editor Notes with the sources checked
   for it, and add a short "Still missing" request (at most 6 concrete items, such as "the
   plumbing licence number" or "one recent project with the neighbourhood and result") to the
   delivery note so Mark can supply them for a revision. Anything Mark supplies later is
   recorded as "provided by Mark, date" and used in the revision.

7. State the structure in one line, then write immediately: "Using [document name] template / default [content type] structure. Writing now." 

### Step 6: Write

Apply the Shared Writing Rules below inside the chosen structure.

### Step 7: Pre-delivery audit, then save to the hub

Run the Pre-Delivery Audit. Fix and re-run until every item passes. Then save it to the
deliverable with references/hub-output.md and give a short delivery note (see Delivery).

---

## CONTENT TYPE INDEX AND BUDGETS

Total length is the target for publishable content (excluding the wrapper). Client templates
or SOPs override these numbers. FAQ answers, CTA blocks, and wrapper blocks count toward
length. Internal links are a TOTAL that includes the Final CTA link and the FAQ links (see Link Budget).

| Content type | Template file | Total words | Opening element | FAQ | Internal links (total) | External links |
|---|---|---|---|---|---|---|
| Service | money-pages | 1,200 to 1,800 | Short Definition (40 to 60) | 5 to 7 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Location / service area | money-pages | 900 to 1,400 | Introduction (50 to 80) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Landing (campaign / PPC) | money-pages | 600 to 1,200 | Hero | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Homepage | money-pages | 900 to 1,500 | Hero | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| About | money-pages | 700 to 1,200 | Brand Summary (40 to 60) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Contact | money-pages | 300 to 600 | Contact Summary (30 to 50) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Team or practitioner bio | money-pages | 400 to 800 | Bio Summary (40 to 60) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Product | ecommerce | 500 to 900 | Product Summary (40 to 60) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Collection / category | ecommerce | 600 to 1,000 (intro 60 to 120 above the grid) | Collection Intro | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Blog post (incl. how-to, listicle) | editorial | 1,500 to 2,500 | TLDR (1 to 3 sentences) | 5 to 8 | 6 to 8 | 3 to 5 (required) |
| Cluster article (a blog post) | editorial | 1,200 to 2,000 | TLDR | 5 to 8 | 6 to 8 (must include its pillar) | 3 to 5 (required) |
| Pillar (a blog post) | editorial | 3,000 to 5,000 | TLDR | 8 to 10 | 6 to 8 | 3 to 5 (required) |
| Comparison / vs / alternatives (a blog post) | editorial | 1,500 to 2,500 | TLDR (states the verdict) | 5 to 8 | 6 to 8 | 3 to 5 (required) |
| Case study | editorial | 800 to 1,500 | Results Snapshot | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Press release | editorial | 400 to 700 | Lead paragraph | none | 6 (site version); wire copy follows the wire's limit | 0 to 2 (allowed kinds only) |
| FAQ hub | editorial | 1,500 to 3,000 | Hub Intro (40 to 80) | 12 to 30 | 6 to 8 | 0 to 2 (allowed kinds only) |
| Glossary / definition | editorial | 600 to 1,200 | Definition (40 to 60) | 5 | 6 to 8 | 0 to 2 (allowed kinds only) |
| GMB post | short-form | 80 to 250 (max 1,500 characters) | BLUF (1 to 2 sentences) | none | none (one button URL) | none |
| GBP business description | short-form | max 750 characters | first sentence | none | none | none |
| Social posts | short-form | per platform | hook line | none | none (one link per post) | none |
| Meta-only update | short-form | meta block only | none | none | none | none |
| Content refresh / rewrite | short-form | matches the original type | per original type | per original type | per original type | per original type |

Rules for this table:
- The FAQ minimum per type is the number in the table. It replaces the old split of 5 for service and blog and 3 for location and landing, because the location and landing templates already required 5.
- "Blog post" for link purposes means the blog post and its how-to and listicle variants, cluster articles, pillars, and comparisons. These carry 3 to 5 external links. Every other long-form type uses "allowed kinds only".
- "Allowed kinds only" means external links may be used only for (a) an official source for a cited statute, code, or standard, and (b) a confirmed third-party review profile (Google Reviews, Clutch, Healthgrades, TripAdvisor). Never more than 2.
- GMB posts, GBP descriptions, social posts, and meta-only updates have no Entity Summary, no FAQ, and no 6 to 8 budget: GMB has one button URL, social has one link per post, GBP descriptions and meta updates have none.

---

## SHARED WRITING RULES

### 1. Meta fields (saved in the hub, never in the article)

Meta Title, Meta Description and Slug are saved in their own hub fields (meta_title,
meta_description, url_slug). Primary Keyword, Secondary Keywords, and any fields a template adds
(for example hero button text, product attributes) go in the team notes. Wherever a template
says "meta block" or "label block", it means these fields and notes.

Meta title:
- Blog, cluster, pillar, comparison, glossary, FAQ hub: 50 to 55 characters, phrased as an AI search query where it reads naturally ("What Is Hydro Jetting and When Do You Need It?")
- Service, location, landing, homepage, about, contact, bio, product, collection, case study: follow the template format (for example Service + Keyword + Location), 50 to 60 characters
- Never identical to the H1

Meta description:
- Blog and other editorial types: 150 to 155 characters
- All other types: 150 to 160 characters
- Answers "what will I get or learn here?", conversational, includes the primary keyword once, no banned words

Slug: lowercase, hyphenated, primary keyword based, 3 to 6 words, no stop words, no dates.
For a refresh, keep the existing slug unless the user asks to change it.

Count characters with code (for example Python len()) before finalizing. Never estimate.

### 2. Headings

- Exactly one H1 per document, under 60 characters, different from the meta title, in the format its template gives. Never in question form unless the template says so.
- Every body H2 is a natural question (Rule L) and answerable as a standalone chunk. Good patterns: "What Is...", "How Does...", "How Much Does... Cost in [City]?", "Who Should...", "Which [X] Is Right for...", "Why Does [X] Matter for...", "What Is the Difference Between X and Y?".
- H3s may be questions or descriptive labels (product names, step names, FAQ questions).
- The wrap-up H2 is a custom question tied to the topic that leads into the Final CTA. Never "Conclusion" or any "in summary" label.
- The FAQ heading is an H2 in question form that never contains "FAQ", for example "What Do Homeowners Ask About Drain Cleaning?". Each question is an H3.
- Heading examples that turn weak labels into questions: "Our Process" becomes "How Does [Brand] Handle [Service] from Start to Finish?"; "Benefits" becomes "What Do [Audience] Gain from [Service]?"; "Why Us" becomes "Why Do [Audience] Choose [Brand] for [Service]?".

### 3. AEO/GEO and AI-recognition writing

- BLUF: every section, paragraph, and FAQ answer opens with the key point. Every H2 section opens with a direct answer sentence that could be quoted alone.
- Definition first: define each primary service, product, or concept on first mention as "[Term] is [one-sentence definition]." Not required for GMB or social posts.
- Self-contained paragraphs: each paragraph names its own subject and holds one idea. Body paragraphs are 2 to 4 sentences and 40 to 120 words. Exempt from the word range: opening elements (they have their own ranges), TLDR, CTA blocks, FAQ answers, numbered steps, list items, table cells, disclaimers, and short-form types.
- Numbered steps: every process uses numbered steps written as "Step 1: [name]" followed by 2 to 4 sentences, each step understandable alone.
- Entity coverage: at least 5 contextualised named entities per 1,000 words (organisations, standards, regulations, certifications, tools, materials, locations, processes). An entity mentioned once with no context does not count.
- Brand naming: use the exact brand, location, and service names. The brand name appears in the opening element, in every CTA block, and in any sentence making a citable claim about the business. "We" and "our" are fine elsewhere, including practitioner-voice sentences such as "In our clinic...". Full tool and platform names on first mention, abbreviations afterward.
- Comparison tables: include one wherever a real comparison exists (options, materials, plans, methods). Never force one. Write it as a Markdown pipe table.
- Remove AI-invisible language: "as mentioned above", "as we discussed", "click here", standalone CTAs with no context, passive voice with an unclear subject, and hedging with no condition attached.
- Specific language: no vague claims ("best", "top", "industry-leading", "our results speak for themselves") unless a verified source supports them. When no data exists, use conservative wording such as "most homeowners", "results depend on", or "typically", without a number.

### 4. Tone and intent

- Match tone, vocabulary, and register to the brand profile and audience.
- Money types (service, location, landing, homepage, about, contact, bio, product, collection): write for readers close to a decision. Lead with value at the top, cover the four trust pillars (benefits, features, expertise, trust signals), handle objections (cost, timeline, fit, guarantees) in the flow and in the FAQ, and use confident language with no pressure tactics or false urgency.
- Editorial types (blog, cluster, pillar, comparison, glossary, FAQ hub): teach first. Every sentence must add clarity, trust, or authority. Move toward the brand's offer only at natural decision points and in CTAs; never turn the body into a sales pitch.
- No fluff. If a sentence could appear unchanged on a competitor's site, rewrite it with brand-specific detail from project files.

### 5. CTAs

- CTA block format: one paragraph of 3 to 4 sentences that names the brand, the next action, and the benefit. Never a button label alone, a one-liner, or a list.
- CTA link: the Final CTA block carries exactly one internal link (Rule D): the verified booking URL with a "Book Now"-style anchor when the site has one; otherwise the reservation URL with a "Reserve Now"-style anchor for reservation brands; otherwise the contact URL with a "Contact Us"-style anchor. Mid-content and hero CTA blocks carry no link (the URL may not repeat).
- CTA action wording: "book" ("Book Now", "Book Online", "book your appointment") only when the site has a verified booking URL; "reserve" for brands that take reservations; "contact us" or "visit us" always; or another brand verb with no banned word ("call", "request a quote", "get directions", "shop the collection" for e-commerce). If the brand's preferred CTA is "Book Now" but no booking URL is verified, rewrite it as "Contact Us" (or "Reserve Now" for reservation brands).
- CTA anchor text (1 to 3 words): "Book Now", "Book Online", or "book your appointment" pointing to the verified booking URL; "Reserve Now" or "reserve your stay" pointing to the reservation URL; "Contact Us" or "visit us" pointing to the contact URL; or the brand name, service name, or a team reference ("our plumbing team") pointing to whichever of those URLs applies. The Final CTA block is the only place action phrases are valid anchors; elsewhere anchors name a topic.
- Placement: long-form types have one mid-content CTA block after the section where the value is clearest, plus the Final CTA. Short-form types follow their template.
- The Final CTA link counts inside the 6 to 8 internal link total.

### 6. FAQ

- Count: per the Content Type Index.
- Questions phrased exactly as users and AI systems ask them; mine People Also Ask and the research from Step 4.
- Answers: 40 to 80 words and 2 to 4 sentences, with the full answer in the first sentence. Never start with "Great question", "Absolutely", or "Yes, ..." padding.
- Only 2 or 3 FAQ answers carry an internal link (one link each, topically relevant, on approved anchor text, after the six-point self-check). The other answers have no link. FAQ links count inside the 6 to 8 total, and the FAQ block may hold up to 3 links.
- Pricing questions: answer with the factors that drive cost and a verified price or range only if it is in project files. Never invent a price.
- No external links in FAQ answers.
- No promotional language in FAQ answers; answer the question, and where an answer carries a link, let it carry the next step.

### 7. Opening elements, wrap-up, Key Takeaways

- Opening element: per type template, placed immediately after the H1, written answer-first, with the brand name in it.
- TLDR (editorial types): 1 to 3 sentences in one compact block, never multiple paragraphs. It starts with the bold lead-in **TLDR:** in the same paragraph, not a heading.
- Wrap-up: custom question H2 that summarizes the decision and hands off to the Final CTA.
- Key Takeaways: required for blog, cluster, pillar, comparison, and landing (as the landing template specifies). 4 to 6 bullets, each a discrete citable fact that makes sense alone, no marketing claims, no links.

### 8. Internal linking

Bans for anchor text (all absolute):
1. No "page" in any form.
2. No "FAQ" in any form.
3. No raw URLs, domains, phone numbers, or email addresses anywhere (Rules B and Q). A tel: or mailto: anchor never contains digits or an address.
4. No instructional or navigational anchors: click here, here, read more, learn more, find out more, visit this, our services, our website, see more, view more, check this out, get started (alone), or any phrase that tells the reader to click instead of naming a topic.
5. No unverified URLs (Rule A).
6. No "book" anchor unless the site has a verified booking URL, and then only pointing to that URL (Rule C). "Book Now", "Reserve Now", "Contact Us", and "visit us" are exempt from ban 4 inside the Final CTA block only.
7. No URL linked twice in one piece, and no repeated anchor text (see Link Budget).
   Exception (Rule J2): the contact or booking URL and Level 1-5 structure URLs may repeat when
   genuinely important, at most 2 times each, with a different anchor each time. Anchor text
   still never repeats.
(Em dashes are covered by Rule E.)

Approved anchor categories (1 to 3 words, no exceptions):
- Brand name or approved variation
- Service name (drain cleaning, local SEO)
- Product or category name (ceramic brake pads, buyer guide)
- Topic (AI search, schema markup, water heater sizing)
- Location or market (Toronto homeowners, Muskoka cottages)
- Audience type (multi-location brands, home service providers)
- Expert reference (our SEO team, our technicians)
- Final CTA block only: "Book Now" or "Book Online" (verified booking URL only), "Reserve Now" or "reserve your stay" (reservation URL), "Contact Us" or "visit us" (contact URL)

Placement process:
1. Write the sentence with no link.
2. Confirm it reads naturally on its own.
3. Find the 1 to 3 word phrase already in the sentence that names the destination.
4. Run the six-point self-check.
5. If every check passes, link those words only. If not, rewrite and repeat.
Never build a sentence around a link or add words just to create anchor text.

Six-point self-check (every internal link, including FAQ and CTA links; also confirm the URL is not already linked in this piece and the anchor is not a repeat):
1. Is the URL verbatim on the approved URL list?
2. Is the anchor 1 to 3 words?
3. Is the anchor in an approved category?
4. Is the anchor free of "page" in any form?
5. Is the anchor free of "FAQ" in any form?
6. Does the sentence read naturally if the link is ignored?
(For the "not already linked" check, the Rule J2 exception applies: the contact or booking URL
and Level 1-5 structure URLs may appear at most twice when genuinely important, with a
different anchor each time.)

Link Budget (internal links, TOTAL per piece):
- Every long-form piece has 6 to 8 internal links in total, made of: exactly 1 Final CTA link (Rule D), 2 or 3 FAQ links, and 2 to 5 body links (whatever brings the total to the target). Types with no FAQ (press release) use body links instead.
- Scale to length at about 1 internal link per 150 words, kept inside 6 to 8: up to about 1,000 words, 6 links; about 1,000 to 1,200 words, 7 links; over about 1,200 words, 8 links. Short pieces sit at the low end; long pieces never go above 8.
- Every URL is linked once only per piece, including the CTA URL (so mid-content and hero CTAs carry no link).
  Exception (Rule J2): the contact or booking URL and Level 1-5 structure URLs may appear a
  second time when genuinely important (for example a mid-content CTA plus the Final CTA). At
  most 2 times each, different anchor text each time, and every repeat counts inside the total.
  All other URLs are still linked once only.
- Anchor variety: every anchor in a piece is different. Use at most one exact-match keyword anchor per piece and never the piece's own primary keyword as an anchor. Mix at least 3 anchor categories (for example service name, location, topic, audience, brand).
- Distribution: at most 1 link per paragraph and at most 2 per body section (the FAQ block may hold up to 3). Spread links across at least 4 parts of the piece (the Final CTA and the FAQ block count as parts).
- Tel: and mailto: links are not internal links and do not count toward the total.
- Every link must fit its paragraph. A forced off-topic link is worse than a placeholder.
- If the approved list lacks enough relevant URLs, fill the gap with bracketed topic placeholders (they count toward the total) and tell the user how many and why.
- Short-form types keep their own limits: GMB one button URL, social one link per post, GBP description and meta updates none.

Core links and rotation (long-form types; uses the Step 2B full sitemap inventory and live internal link audit):
Every link chosen below (core and rotation) must come from the Step 2B "Usable links for this
piece" shortlist built in the live website link check. Orphaned shortlist URLs that fit the
topic are strong rotation picks.
Why: when every piece links the same few obvious URLs, the rest of the client's sitemap gets
no internal links and those URLs decline in KPIs. Links must rotate across the whole sitemap.
1. Required core links in every piece:
   - the homepage (1 link, usually on the brand name in a body paragraph; never "homepage" or
     "home page" as anchor text, Rule C),
   - the contact or booking URL as the Final CTA link (1 link, Rule D),
   - 1 to 5 Level 1-5 structure URLs (the site's core hierarchy: main service or category URLs
     and the other core URLs in the main navigation), scaled to the total in point 2.
2. At least half of the internal links in each piece go to relevant but under-linked URLs
   (rotation links): deeper service URLs, location and service-area URLs, older blogs,
   products and collections. Scale the Level 1-5 count so the rotation half always holds:
   - 6 links: homepage + CTA + 1 Level 1-5 URL + 3 rotation links
   - 7 links: homepage + CTA + 1 Level 1-5 URL + 4 rotation links
   - 8 links: homepage + CTA + 2 Level 1-5 URLs + 4 rotation links
   - 12 links (where a type allows it): homepage + CTA + up to 4 Level 1-5 URLs + 6 or more rotation links
   A Rule J2 repeat of the contact, booking, or a Level 1-5 URL comes out of the core share,
   never out of the rotation half; if there is no room, skip the repeat.
3. Pick rotation links in this order, always among URLs relevant to the topic: (a) declining
   URLs flagged in Step 2B (losing clicks or rankings in the progress sheet, KPI data, or Search
   Console), linked first; (b) URLs with 0 or few inbound links in the Step 2B live internal
   link audit, lowest count first; (c) other relevant deeper URLs. URLs the audit shows as
   already heavily linked are deprioritized and used only when nothing less linked fits the
   topic. This deprioritizing never applies to the core links (homepage, the contact or booking
   CTA, and Level 1-5 URLs), which stay required per point 1. Do not cycle the same few URLs
   piece after piece.
4. No internal link stuffing: stay inside the existing counts and caps, keep at most 1 link per
   paragraph and 2 per body section, and every link must fit its topic and sentence naturally.
   Relevance always beats rotation: if no relevant under-linked URL fits, use a relevant URL
   that fits (or a bracketed placeholder per the Link Budget) rather than forcing one in. All
   current rules stay as they are (caps, one Final CTA link, varied anchor text, the six-point
   self-check).
5. Link log: every draft ends with an "Internal Links Used" table, placed as the last item of
   the Editor Notes wrapper (never published), with the columns URL | Anchor text | Where in the
   copy (heading or element) | Page type (service, location, product, collection, blog,
   homepage, contact or booking) | Link role (Core Level 1-5 or Rotation). It shows the team
   which URLs this piece used. Under-linked URLs are found by the live internal link audit in
   Step 2B, not by a log tab: never read or write a log tab in the progress sheet for this.
   The table title is a wrapper label like "E-E-A-T Evidence Used", allowed under Rule H
   because the Editor Notes are deleted before publishing.
   The table also carries a sixth column, Status, showing "Verified live" for each URL (it
   passed the Step 2B live website link check this session).
Short-form types (GMB, social, GBP description, meta updates) keep their own limits and are not
affected by this subsection.

Linking map (from the original template notes; choose the most relevant targets, since the 6 to 8 total cannot cover every URL): homepage links to core services;
service URLs link to location URLs and the questions hub if one exists; location URLs link to
service URLs and the questions hub; blog and other editorial URLs link to service and location
URLs.

Link priorities by type are listed in each template (for example service: related services,
location URLs, case studies; blog: relevant service and location URLs, pillar, related posts).
Always check the approved list for a case study or results URL and a testimonials URL and link
one of them in a body section when found and when the budget allows (see eeat-by-industry.md).

Before and after examples (apply exactly):
- WRONG: "If you want to learn more, visit the contact page." RIGHT: "[Brand] works with home service providers to improve local search visibility and generate more qualified inbound calls." Link on "home service providers".
- WRONG: "Check our FAQ for answers to common questions." RIGHT: "Businesses often ask whether AI search requires a completely separate strategy from traditional SEO." Link on "AI search".
- WRONG: "Visit https://example.com/services/local-seo to learn more." RIGHT: "Most service-area businesses see the fastest local gains through local SEO combined with a consistent Google Business Profile strategy." URL embedded on "local SEO".
- WRONG: "To learn more about technical SEO, click here." RIGHT: "Sites with crawl errors or slow load times are addressed as part of every technical audit." Link on "technical audit".
- WRONG: "Visit our local SEO services page to find out what we offer." RIGHT: "Businesses in competitive local markets often pair local SEO with content optimisation to build rankings that compound over time." Link on "local SEO".
- WRONG: "Read more about our approach here." RIGHT: "The way AI search processes and ranks content has shifted significantly since large language models became a primary interface for discovery." Link on "AI search".

### 9. External linking

- Blog posts (blog, how-to, listicle, cluster, pillar, comparison) carry 3 to 5 external links; fewer than 3 or more than 5 fails the audit. Every other long-form type uses only the allowed kinds listed under the table (0 to 2). External links never count toward the 6 to 8 internal total.
- Approved sources in priority order: government (.gov and national equivalents), educational (.edu), official regulatory or industry bodies, peer-reviewed research, nationally recognised news or trade publications citing data, official product or platform documentation.
- Never link competitors, aggregator directories, low-authority blogs, or sources that contradict the brand.
- Body sections only: never in the FAQ, CTA, TLDR, opening element, or Key Takeaways.
- Anchor 2 to 5 words describing what the link contains, inside a natural sentence.
- Spread across at least 3 sections for blog posts; max 2 per section and 1 per paragraph; never link the same external URL twice.
- Four-point external self-check: (1) approved source type, (2) anchor 2 to 5 words and descriptive, (3) sentence reads naturally without the link, (4) the link strengthens E-E-A-T without pulling readers away unnecessarily.
- Open every external URL in this session and confirm it loads and supports the claim. Never cite a URL from memory.

### 10. E-E-A-T

- Use only Verified items from the Evidence Bank (Step 5B).
- Follow the E-E-A-T placement line of the content type's template: it says which evidence goes into which existing section.
- Apply the Universal rules and the matching industry type from references/eeat-by-industry.md.
- Write each signal with the integration patterns in references/eeat-writing-guide.md: proof next to the claim it proves, one signal per sentence, each tied to a reader benefit.
- Hit the density target for the type; spread signals across sections; never more than 2 per paragraph or 3 in a sentence; no self-praise adjectives without an attributed third party.
- No E-E-A-T heading or labeled proof block; no signals in the TLDR, Key Takeaways, headings, or alt text.
- Use the exact disclaimer wording from the disclaimer table in eeat-by-industry.md; do not write variants.
- Track every signal you place (item, section, source) for the Editor Notes.

### 11. Facts, sources and hallucination guards (Rule S)

- Every number, statistic, price, rating, review count, award, year founded, credential, address, phone number, and policy must trace to a project file or a source opened in this session. Keep a private source log while writing; list external sources in the delivery note, never in the content.
- No placeholder statistics such as "[X]% of clients" in the content.
- Statistics older than 3 years need the year in the sentence ("a 2024 survey by...") or should be replaced with newer data.
- Never invent reviews, testimonials, quotes, case results, or team members. Quotes in case studies and press releases must come from project files; if none exist, mark the quote with a bracketed placeholder such as [quote from the owner] and flag it.
- Never state prices, availability, hours, or timelines unless project files confirm them.
- If research and project files disagree, project files win; mention the conflict in the delivery note.

### 12. Special situations

- YMYL (legal, medical, finance, insurance): disclaimer per eeat-by-industry.md, no individual advice, claims only from named authoritative sources, regulator advertising rules respected (for example some health regulators restrict testimonials). Recommend in the delivery note that a qualified professional review the piece before publishing.
- E-commerce: product facts (specs, materials, sizes, prices, shipping and return terms) only from the product feed, project files, or the live product URL. Never fabricate reviews or ratings. Avoid duplicating manufacturer descriptions word for word.
- Multi-location brands: each location piece must be substantially unique (at least 40 percent unique local detail: neighbourhoods, landmarks, local regulations, climate or seasonality, local team, local reviews). Use that location's exact NAP. Never swap the city name into a copy of another location's text (doorway risk). Link nearby location URLs only when they exist on the approved list.
- Brand-banned words from project files are treated like Rule C words.

### 13. Images

The hub adds photos itself, from the client's own photo library (chosen by their tags), and
writes their placement. So the article has no images, image placeholders, image suggestions,
file names, or alt text. Where a template asks for an image note, skip it unless the client has
no suitable photos; then one line in the team notes says what photos would suit, so the team
can add and tag them.

### 14. Publish readiness

- No system labels, process notes, or rule references in the content (Rule H).
- Only the Markdown Rule I allows. No visible "H2:" or "H3:" markers.
- Brackets only for verified topic link placeholders or flagged quote placeholders.
- The meta title, description and slug live in their own fields; nothing from them or the team notes appears in the article.
- The content must read as expert, human, publish-ready copy, not as templated text.
- Wrapper blocks (Schema Recommendations, Entity Summary, Change Summary, Editor Notes) are
  saved as team notes on the deliverable, never in the article; clients never see them.

---

## PRE-DELIVERY AUDIT

Run every check against the actual draft. Fix and re-run until all pass. Do not save to the
hub before that.

### Mandatory phone and email scan (Rule Q)

1. Before saving, write the full text (H1, article Markdown, meta title, meta description,
   slug, and every team note) to a text file and run scripts/phone_scan.py on it. It skips
   Markdown link targets and checks every tel: and mailto: anchor. If the script cannot run, apply the patterns below with any
   regex tool. Scanning by eye does not count.
   Patterns (Python regular expressions, the same ones scripts/phone_scan.py uses):
   - Phone, 7 to 15 digits with optional spaces, dots, dashes, parentheses, or a leading +:
     (?<![\w/])\+?\(?\d(?:[\s.\-()]{0,2}\d){6,14}(?![\w/])
   - Toll-free (a leading 1, or parentheses, around the prefixes 800, 833, 844, 855, 866, 877, 888), alone or followed by digits or capitals:
     (?<!\w)(?:\+?1[\s.\-]?\(?8(?:00|33|44|55|66|77|88)\)?|\(8(?:00|33|44|55|66|77|88)\))(?:[\s.\-]?[A-Z0-9]){0,10}(?!\w)
   - Vanity (a 3-digit block followed by a block with capital letters):
     (?<!\w)(?:\+?1[\s.\-]?)?\(?\d{3}\)?[\s.\-]?(?=[A-Z0-9\s.\-]*[A-Z]{2})[A-Z0-9]{3}[\s.\-]?[A-Z0-9]{4,}(?!\w)
   - Email address: [A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}
   - Anchor check: the visible anchor of every tel: or mailto: link must contain no digit (\d) and no "@".
2. Rewrite every match: a phone becomes a tel: link (the number only in the link target) on
   wording with no digits, such as "call our team" or "call [Brand]"; an email becomes a mailto:
   link on words such as "email our team". If the match is not a phone (a year range written with a
   dash, a licence, SKU, or ZIP+4 number), reword it (write year ranges with "to") or, when it must stay,
   confirm it is not a phone and list it in the Editor Notes as a checked non-phone match.
3. After saving, read the deliverable back (get_deliverable), write its saved article to a text
   file, and run scripts/phone_scan.py on it again. Fix with save_draft until it reports 0.
4. Record the result in the Editor Notes: "Phone scan: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors"
   plus any checked non-phone matches.

Gates and setup
[ ] Content type and keyword confirmed (Rule F)
[ ] Brand profile built from project files or the client's own site
[ ] Approved URL list built and cleaned, or the no-sitemap notice added
[ ] Cannibalization check done; if a conflict was found, the user chose an option and it was applied
[ ] Structure stated in one line; client template used if one exists, otherwise the type template

Structure
[ ] Every section of the chosen template present, in order
[ ] Exactly one H1, in the template format, under 60 characters, different from the meta title
[ ] Opening element correct for the type, directly after the H1, within its range; no Direct Answer Block
[ ] All body H2s are questions; wrapper H2s are the only exceptions
[ ] Wrap-up H2 (where the template has one) is a custom question, never "Conclusion"
[ ] FAQ count matches the type; FAQ heading is a question without "FAQ"; questions are H3
[ ] Key Takeaways present where required (4 to 6 bullets, no links)
[ ] Total length inside the type range (or the client SOP range)

Writing
[ ] BLUF openers throughout; key terms defined on first mention
[ ] Body paragraphs 2 to 4 sentences and 40 to 120 words (exemptions respected)
[ ] Processes use "Step 1:" style numbered steps of 2 to 4 sentences
[ ] At least 5 contextualised entities per 1,000 words
[ ] No vague or unverified claims; tone matches brand and intent
[ ] Comparison table included where a real comparison exists

Banned content (scan every sentence)
[ ] No em dashes anywhere, including the meta fields and team notes
[ ] No "page", "section", "form", "overview" (whole word) in content; no "FAQ" in content
[ ] "Book" appears in CTA or anchor text only if the site has a verified booking URL, and every "book" anchor points to that URL
[ ] CTA and action anchors use only "Book Now" style (verified booking URL), "Reserve Now" style (reservation brands), "Contact Us" or "visit us", or other brand verbs without banned words
[ ] No raw URLs or domains anywhere
[ ] Phone and email scan run on the draft text with scripts/phone_scan.py (or the listed regex): 0 raw phone numbers in any format (local, international, toll-free, vanity) and 0 raw email addresses anywhere, including tables, the meta fields, and the team notes
[ ] Every phone is a tel: link and every email a mailto: link, each on visible wording with no digits and no address
[ ] Street address visible only in contact and location content
[ ] No instructional anchors; only the Markdown Rule I allows (no # H1, images, HTML); no visible heading markers; no system labels
[ ] No brackets except approved placeholders; no author byline or last-reviewed placeholders
[ ] No labeled E-E-A-T block; no brand-banned words

Links
[ ] Internal links total 6 to 8 (Final CTA and FAQ links included), scaled to about 1 per 150 words
[ ] No URL linked twice; every anchor different; at most one exact-match keyword anchor; the piece's own primary keyword never used as an anchor
[ ] Rule J2 exception only: any repeated URL is the contact or booking URL or a Level 1-5 structure URL, genuinely important, at most 2 times, with a different anchor each time
[ ] Full sitemap inventory and live internal link audit built (Step 2B: live content URLs from the progress sheet opened, inbound link counts per target URL, unreachable URLs noted, or sitemap-only fallback stated); the homepage, the contact or booking CTA, and 1 to 5 Level 1-5 URLs (scaled to the total) are linked
[ ] At least half of the internal links are rotation links to relevant under-linked URLs, declining URLs first, then the lowest inbound counts from the audit; heavily linked non-core URLs deprioritized; no link stuffing, every link fits its topic and sentence
[ ] "Internal Links Used" table (URL, anchor, where, page type, Core Level 1-5 or Rotation) is the last item in the Editor Notes; no log tab read or written
[ ] Live website link check done (Step 2B): every internal link is on the verified "Usable links for this piece" shortlist (200, no redirect chain, not 404 or noindex, self-canonical, not thin, duplicate, or test), and the Internal Links Used table shows Status "Verified live"
[ ] At most 1 link per paragraph, 2 per body section, 3 in the FAQ block; spread across at least 4 parts
[ ] Exactly 2 or 3 FAQ answers carry an internal link
[ ] Every CTA block is 3 to 4 sentences; the Final CTA has exactly one internal link (booking URL with "Book Now"-style anchor if verified, else reservation URL with "Reserve Now"-style anchor for reservation brands, else contact URL with "Contact Us"-style anchor); other CTA blocks have no link
[ ] Every internal link passed the six-point check and is verbatim on the approved list
[ ] External links: blog posts 3 to 5; other types 0 to 2 allowed kinds only; body sections only, no repeats, opened and verified this session, four-point check passed
[ ] Case study and testimonials URLs checked and linked if they exist

E-E-A-T and facts
[ ] All six Step 5B sources checked in order (attached files and project knowledge, onboarding sheet, progress sheet, GBP, live site and review platforms, other connected data); unreachable sources logged with a reason
[ ] Evidence Bank has a source, date checked, and status for every item; conflicts between sources noted
[ ] No pause to ask for proof; remaining gaps listed in the Editor Notes with the sources checked, and in the delivery note's "Still missing" request
[ ] Only Verified bank items used; nothing invented, estimated, or rounded up
[ ] Template's E-E-A-T placement line followed; density target for the type met (or the shortfall listed as a gap after all sources were checked)
[ ] Signals spread across sections; no paragraph with more than 2, no sentence with 3 or more, no unattributed self-praise
[ ] No E-E-A-T heading or labeled proof block; no signals in TLDR, Key Takeaways, headings, or alt text
[ ] Industry type matched; Universal plus industry signals woven in
[ ] YMYL disclaimer present for legal, medical, finance (exact wording)
[ ] Correct results disclaimer next to every outcome
[ ] Every fact traces to a project file or a source opened this session; nothing invented

Meta, saving and team notes
[ ] Meta title and description lengths verified with code
[ ] Slug follows the rules
[ ] Schema Recommendations block matches the type (schema-guide.md)
[ ] Entity Summary table present where required
[ ] No images, image placeholders or alt text in the article (the hub adds photos)
[ ] Editor Notes saved as team notes with the Source Log, the E-E-A-T Evidence Used table, and the gaps (each note under 2,000 characters)
[ ] All five fields saved and read back; the scan of the saved article reports 0, and the Editor Notes state "Phone scan: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors"

---

## DELIVERY

Save to the hub with references/hub-output.md: the H1, the article as Markdown, the meta
title, the meta description and the slug on the deliverable (save_draft through the Whissel Hub
connector, or save_article in the hub's own writer), then the wrapper as team notes. No DOCX
and no file. If no hub tool is available, give the five fields in the chat as hub-output.md
describes.

GBP posts are saved in the hub as post copy, button and post type (see the GMB template).
GBP descriptions, social posts, and bulk meta updates have no hub deliverable: show them in the
chat as plain text so they can be copied. If the user explicitly asks for another format (Google
Doc, HTML, CSV for bulk meta), deliver that format and keep every content rule.

Delivery note (in the chat, never in the article): one short list with the structure used, word
count, link counts (internal total with the CTA, FAQ, and body split, plus external), any placeholders and why, external sources
used, any conflicts between files and research, cannibalization decision applied, and any item
the user must supply or verify (quotes, prices, YMYL review), plus a one-line E-E-A-T summary
(signals used vs the density target), and a "Still missing" request listing the gaps that remain
after all six sources were checked (non-blocking; at most 6 concrete items).

Editor Notes (the last team notes on the deliverable, never published): the Step 5B Source Log (each source, reached
or not, what was found, and the reason if not reached), then "E-E-A-T Evidence Used" as a table
with the columns Signal | Letter (E, E, A, or T) | Placed in (the heading or element) | Source,
then the remaining gaps, each with the sources checked for it, then any source conflicts and
any claims removed because they could not be verified, then the phone scan result line
("Phone scan: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors") with any checked
non-phone matches. The Editor Notes never write out a phone number or email address either.
The Editor Notes end with the "Internal Links Used" table (see "Core links and rotation" in
section 8), after the phone scan line. The delivery note also states the core vs rotation link
split, how many live progress-sheet URLs were checked in the live internal link audit (and any
that could not be loaded and were skipped, or that the sitemap-only fallback was used), and
which under-linked URLs were picked as rotation links.
It also states how many URLs are on the "Usable links for this piece" shortlist (connected vs
orphaned), any URLs added from the live site that were missing from the sitemap, and every
broken or redirecting URL found on the site (URL, what is wrong, where it was found) for the
team to pass to the webdev; these are reported only, never fixed.
