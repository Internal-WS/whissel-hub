# Templates: E-commerce

Product and collection or category. Read SKILL.md first; every shared rule applies.

E-commerce fact rule: specs, materials, dimensions, sizes, compatibility, prices, stock,
shipping, returns, and warranty come only from the product feed, project files, or the live
product URL opened this session. Never invent ratings or review counts. Never copy the
manufacturer description word for word; rewrite it with the brand's voice and add buyer guidance.

CTA wording for e-commerce: "shop the collection", "add it to your cart", "contact us" for
questions, "Book Now" only if the store has a verified booking URL (fittings, appointments), or
another brand-approved verb without banned words. The Final CTA carries exactly one internal
link (Rule D): the verified booking URL if one exists, otherwise the contact URL; if neither is
on the approved list, flag it as Rule D requires.

---

## 1. Product

Use when: a single product or SKU (with variants).

Total: 500 to 900 words. Keep the top of the copy short; detail goes lower.

Meta block (adds fields):
- Meta Title: Product Name + key attribute or category + Brand (50 to 60 characters)
- Meta Description: 150 to 160 characters, the main benefit, a differentiator, and a shopping cue
- Slug: follow the store's product URL pattern from the approved list
- Primary Keyword, Secondary Keywords
- Product Attributes: the structured facts used (SKU, GTIN if known, material, size range, price, availability), each with its source, for the merchant to check against the feed

H1: Product name as the store sells it (plus a key attribute if the store's naming allows). Not a question.

Sections in order:

| # | Section and heading pattern | Words | What it must contain |
|---|---|---|---|
| 1 | Product Summary (no heading) | 40 to 60 | "[Product] is a [category] that [main job] for [buyer]." Brand named. |
| 2 | Key Features (bullets, no H2 required; if the store template uses a heading, make it "What Makes [Product] Different?") | 4 to 6 bullets, 10 to 25 words each | Feature then benefit, each from verified specs. |
| 3 | "Who Is [Product] Best For?" | 80 to 140 | Use cases and buyer types, plus who should choose a different product (link that product or collection). |
| 4 | "What Are the Specifications of [Product]?" | table | DOCX table, two columns: Specification, Detail. Verified values only. |
| 5 | "How Do You Use or Care for [Product]?" | 80 to 160 | Numbered steps if there is a process (setup, sizing, care). Link a size or care guide if on the list. |
| 6 | "How Does [Product] Compare to [Alternative or Variant]?" | table plus 60 to 100 | Optional; include when the store sells close alternatives or variants. |
| 7 | "What Do Shipping, Returns, and Warranty Look Like?" | 60 to 120 | Store policy exactly as written in project files; link the one most relevant policy URL. |
| 8 | Final CTA block | 3 to 4 sentences | No separate wrap-up H2 for product copy. |
| 9 | FAQ (5) | | Sizing, compatibility, materials, care, shipping or returns. |
| 10 | Wrapper | | Schema, Entity Summary, Image Recommendations |

E-E-A-T placement (from the Evidence Bank, woven into the existing sections above, never a labeled block; signal target: 4 to 7; see eeat-writing-guide.md; quoted examples show phrasing only, every fact must come from the bank):
- Product Summary: one sourcing, testing, or making detail ("Cut from full-grain leather sourced from a tannery in León").
- Key Features: certifications or test results attached to the feature they prove (UL-listed, lab-tested to 50,000 cycles).
- Who It Is Best For: a real customer use case from reviews, attributed generally ("Reviewers who hike wet trails mention...").
- Care or Use: the team's first-hand tip from testing or support tickets.
- Shipping, Returns, Warranty: the exact policy wording (Trust).
- Final CTA lead-in: warranty or return window. Review rating and count only if shown on the live product URL.

Internal links: 6 to 8 total (target 6 or 7 by length) = 1 Final CTA link (booking URL with a "Book Now"-style anchor if verified, else reservation URL, else contact URL, per Rule D) + 2 or 3 FAQ links + 3 or 4 body links. No URL twice, every anchor different. Body priority: parent collection, 1 related or complementary product, 1 size or care guide or policy URL.
Slot check: 1 CTA + 2 or 3 FAQ + 3 or 4 body = 6 or 7.
External: up to 2 allowed kinds (certification body, official standard).
Schema: Product with name, image, description, sku, gtin, brand, offers (price, priceCurrency,
availability) only from verified data; aggregateRating and review only if real reviews exist on
the site; BreadcrumbList; FAQPage.
Images: list required shots (main on white, scale or in-use, detail, variants) with alt text
naming product, colour, and angle.

Planning notes: for variants, write one description that covers all variants and list
variant-specific facts in the specs table. Avoid near-duplicate descriptions across sibling SKUs.

---

## 2. Collection or category

Use when: a listing of products (category, subcategory, brand, or curated collection).

Total: 600 to 1,000 words, split into a short top block above the product grid and a longer
block below it. Mark the split in the DOCX with a label-styled line "Below the product grid"
placed in the wrapper style so the merchant knows where to paste each part (this label is the
one permitted placement note, and it is styled like a meta label, not as content).

Meta block:
- Meta Title: Category + key modifier + Brand (50 to 60 characters). Example: "Women's Trail Running Shoes | [Brand]"
- Meta Description: 150 to 160 characters, range, top attributes, a shopping cue
- Slug: store collection pattern from the approved list
- Primary Keyword, Secondary Keywords

H1: Category name as shoppers search it. Not a question.

Above the grid:

| # | Section | Words | What it must contain |
|---|---|---|---|
| 1 | Collection Intro (no heading) | 60 to 120 | What the collection is, who it is for, the range (styles, materials, price band if verified), brand named, 1 link to a subcategory. |

Below the grid:

| # | Section and heading pattern | Words | What it must contain |
|---|---|---|---|
| 2 | "How Do You Choose the Right [Category]?" | 150 to 250 | Buying criteria (fit, material, use case, size) with 1 link to a buying or sizing guide. Comparison table of types where useful. |
| 3 | "What Types of [Category] Does [Brand] Carry?" | 120 to 200 | Subcategories or styles named; link 1 or 2 not already linked (the product grid and filters cover the rest). |
| 4 | "Why Shop [Category] at [Brand]?" | 80 to 140 | Verified policies, guarantees, sourcing, review profile link. |
| 5 | Final CTA block | 3 to 4 sentences | |
| 6 | FAQ (5) | | Sizing, materials, care, shipping, returns, which type to pick. |
| 7 | Wrapper | | Schema, Entity Summary, Image Recommendations (category banner and lifestyle shots) |

E-E-A-T placement (from the Evidence Bank, woven into the existing sections above, never a labeled block; signal target: 4 to 6; see eeat-writing-guide.md; quoted examples show phrasing only, every fact must come from the bank):
- Collection Intro: one curation proof (how the range is selected or tested, years selling this category).
- How to Choose: the team's first-hand buying advice from support or fitting experience.
- Types Carried: brand authorisations or certifications that apply to the range.
- Why Shop Here: return policy, warranty, store rating and count with the review link.
- Final CTA lead-in: free returns or guarantee as written in policies.

Internal links: 6 to 8 total (target 6 or 7 by length) = 1 Final CTA link (booking URL with a "Book Now"-style anchor if verified, else reservation URL, else contact URL, per Rule D) + 2 or 3 FAQ links + 3 or 4 body links. No URL twice, every anchor different. Body priority: 1 subcategory in the intro, 1 buying or sizing guide, 1 or 2 more subcategories or a related collection.
Slot check: 1 CTA + 2 or 3 FAQ + 3 or 4 body = 6 or 7. Tight: most subcategories are named, not linked.
Schema: CollectionPage, ItemList (product URLs from the approved list), BreadcrumbList, FAQPage.
