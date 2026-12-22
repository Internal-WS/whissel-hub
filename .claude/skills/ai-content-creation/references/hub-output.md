# Hub Output

The finished piece is saved straight into the deliverable in the Whissel Hub. There is no DOCX,
no file to download, and nothing to paste. Save only after the Pre-Delivery Audit passes.

## Where it goes

Use the first route that is available:

1. **Whissel Hub connector** (tools such as `save_draft`, `add_note`, `get_deliverable`).
   Find the deliverable with `list_clients`, then `list_deliverables` (stage "to_write"), then
   `get_deliverable` if the user did not give an id. Save the five fields below with
   `save_draft`. Leave `send_to_qa` out: when a first draft has all five fields, the hub adds
   photos from the client's library and sends it to QA1 on its own. If the deliverable already
   has an article (a refresh, or work sent back by QA or the client), `replace_article: true`
   is needed, and only after the person confirms. Then save the wrapper as team notes with
   `add_note` (see "Team notes" below).
2. **The hub's own writer** (a `save_article` tool). Call it once, with the final five fields and
   the wrapper in `team_notes` (a list of notes, one block per note, as in "Team notes" below).
   The hub splits a long note itself. You cannot read the deliverable back here, so run every
   check on your own text before the call.
3. **No hub tool available.** Give the five fields in the chat, each under its own bold label,
   with the article inside one Markdown code block so it copies cleanly, then the wrapper below
   it. Save nothing to disk unless the user asks for a file (then a .md file named
   brand-name-content-type-primary-keyword.md in an outputs/ folder).

## The five fields

| Field | What goes in it |
|---|---|
| h1 | The headline as plain text: no # in front, under 60 characters, different from the meta title |
| article_markdown | The whole publishable content, from the opening element to the last block of the template, without the H1 |
| meta_title | Plain text, length counted with code |
| meta_description | Plain text, length counted with code |
| url_slug | Lowercase words joined by hyphens, per the slug rules in SKILL.md |

Only publishable content goes in the article. These never do: the meta block, keywords, the
no-sitemap notice, Schema Recommendations, Entity Summary, Change Summary, Editor Notes,
image suggestions, file names, alt text, or any label for the editor.

## Markdown rules for the article

The hub turns the Markdown into the page, so it must be clean, ordinary Markdown:

- `##` for every H2 and `###` for every H3. No `#` (the H1 is its own field) and no `####`.
- Paragraphs separated by one blank line. No line breaks inside a paragraph.
- Bullet lists with `- `, numbered lists with `1. `, one item per line, no nested lists.
- Links as `[anchor text](https://full-url)`. Phone links as `[call our team](tel:+14165550100)`
  and email links as `[email our team](mailto:name@example.com)`: the number or address only in
  the link target, never in the anchor (Rule Q). No bare URLs and no `<https://...>` autolinks.
- Bold (`**text**`) only where a template asks for a label or lead-in: the TLDR starts with
  `**TLDR:**` in the same paragraph, and steps may start with a bold step name
  (`**Step 1: Free inspection.**`). Never bold for emphasis, and no italics.
- Tables as pipe tables with a header row, for example
  `| Specification | Detail |` then `| --- | --- |` then one row per line. Every cell filled.
- No images or image placeholders (the hub adds photos from the client's own library), no HTML
  tags, no blockquotes, no horizontal rules, no code blocks, no footnotes, no emoji.
- Write verified quotes as an ordinary paragraph with quotation marks and the person named.

## Team notes (the wrapper)

With the hub connector, save the wrapper as notes on the deliverable with `add_note`. A note
holds at most 2,000 characters, so split the wrapper into several notes, one block or part of a
block per note, in this order, each starting with its title ("Editor Notes 1 of 4: ..."). Notes
are plain text: write tables as one line per row with the columns separated by " | ".
Clients never see these notes.

1. NOTICE (only when no URL list could be built; exact wording from SKILL.md Step 2B)
2. Keywords and placement: Primary Keyword, Secondary Keywords, any type-specific meta fields
   (hero button text, product attributes), and for collection pages which heading starts the
   part that goes below the product grid
3. Schema Recommendations (schema-guide.md)
4. Entity Summary (Entity | Type)
5. Change Summary (refreshes only)
6. Editor Notes: the Step 5B Source Log, "E-E-A-T Evidence Used" (Signal | Letter | Placed in |
   Source), the remaining gaps with the sources checked for each, source conflicts, removed
   claims, the phone scan line, and last the "Internal Links Used" table

The notes never write out a phone number or email address either (Rule Q).

## Checks before and after saving

1. Before saving, write the article and every other field to a text file and run
   `scripts/phone_scan.py` on it. It reads Markdown links, so a tel: or mailto: target is fine,
   but a number or address in visible text or in an anchor is flagged. It must report
   "Phone scan: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors"; fix and re-run until it
   does, and put that line in the Editor Notes.
2. After saving through the connector, read the deliverable back with `get_deliverable` and
   confirm: the H1, meta title, meta description and slug are saved; the article's headings came
   through as H2 and H3; no em dashes (U+2014); internal links to the client domain total 6 to 8
   for long-form types with no URL repeated; the Final CTA holds exactly one of them; blog posts
   hold 3 to 5 external links (tel: and mailto: links are not counted). Fix with `save_draft`
   (`replace_article: true`, since it is your own draft) if anything is off.

## Checklist before delivery

- [ ] All five fields filled; nothing from the wrapper inside the article
- [ ] Article is clean Markdown per the rules above; no images, HTML or `#` H1
- [ ] Phone scan reports 0 on the saved text, and the line is in the Editor Notes
- [ ] Every tel: and mailto: anchor is wording with no digits and no address
- [ ] Wrapper saved as team notes (add_note, or team_notes in save_article), or given in the chat
- [ ] Saved deliverable read back and checked (connector)
