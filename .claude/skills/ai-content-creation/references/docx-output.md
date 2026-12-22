# DOCX Output

Build the DOCX only after the Pre-Delivery Audit passes.

## Library and environment

These rules are written for the docx JavaScript library (npm package "docx", docx-js).
1. Check for Node.js and the docx package; install it with npm if missing and allowed.
2. If Node is not available, use python-docx and apply the same visual rules (styles, fonts,
   real bullet and numbering definitions, real tables with fixed widths, real hyperlinks built
   as relationship-based hyperlink runs). The docx-js-specific rules below then translate to
   their python-docx equivalents.
3. Before building, run scripts/phone_scan.py on the draft text (see the Pre-Delivery Audit in
   SKILL.md) and fix every match.
4. After saving, run scripts/phone_scan.py on the .docx. It must report "Phone scan: 0 raw
   numbers, 0 raw emails, 0 bad tel/mailto anchors"; otherwise fix and rebuild. Put that line
   in the Editor Notes.
5. After saving, also re-open the file with code (for example python-docx or unzip and parse
   document.xml) to confirm: one H1, headings use real heading styles, hyperlinks are present
   and point to the intended URLs, no em dash characters (U+2014), no markdown symbols, the
   Editor Notes block is the last element, internal hyperlinks to the client domain total 6 to 8
   for long-form types with no URL repeated, the Final CTA holds exactly one of them, and blog
   posts hold 3 to 5 external hyperlinks (tel: and mailto: links are not counted).

## Page and font setup

- Page size: US Letter, 12240 x 15840 DXA; margins 1440 DXA on all sides
- Default font Arial throughout
- Body: Arial 11pt (size 22 half-points), 160 twips spacing after each paragraph
- H1: Arial 18pt bold, color #1a1a2e, one per document, outlineLevel 0
- H2: Arial 14pt bold, color #1a1a2e, outlineLevel 1
- H3: Arial 13pt bold, color #333366, outlineLevel 2
- Label style (meta block fields, TLDR label, wrapper labels): Arial 11pt bold, color #666666

## Critical docx-js rules

- Never use \n inside a TextRun; use separate Paragraph elements for line breaks.
- Never use raw unicode bullet characters; use LevelFormat.BULLET with a numbering config reference.
- Numbered lists use LevelFormat.DECIMAL with a numbering config reference.
- Tables: width with WidthType.DXA, never percentages; columnWidths on the table AND a width on each cell.
- Table shading uses ShadingType.CLEAR, never ShadingType.SOLID.
- Every heading paragraph style definition includes outlineLevel.
- PageBreak elements always sit inside a Paragraph, never standalone.
- Every internal and external link uses ExternalHyperlink. Phone links use the tel: scheme (for example tel:+1 followed by the digits, in the link target only) and email links mailto:. The visible anchor of a tel: or mailto: link contains no digits and no address ("call our team", "email our team"). Never write a raw URL, phone, or email as visible text anywhere, including tables, alt text, captions, the meta block, and the wrapper.

## Checklist before delivery

- [ ] Draft text scanned with scripts/phone_scan.py: 0 raw phone numbers (any format), 0 raw emails
- [ ] Built .docx scanned with scripts/phone_scan.py: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors
- [ ] Every tel: and mailto: anchor is wording with no digits
- [ ] Editor Notes contain "Phone scan: 0 raw numbers, 0 raw emails, 0 bad tel/mailto anchors"
- [ ] One H1, real heading styles, hyperlinks resolve to approved URLs, no em dashes, no markdown symbols

## Document order

1. NOTICE (only when no URL list could be built; exact wording from SKILL.md Step 2B)
2. SEO Meta Block in label style: Meta Title (count), Meta Description (count), Slug, Primary Keyword, Secondary Keywords, plus any type-specific fields
3. The content in the exact order of the chosen structure (client template or type template), including the opening element, mid-content CTA, wrap-up, Final CTA, FAQ, and Key Takeaways where the template places them
4. Schema Recommendations (wrapper H2, bullets)
5. Entity Summary (wrapper H2, two-column table: Entity | Type; types: Organisation, Standard, Regulation, Tool, Location, Process, Certification, Product, Person)
6. Image Recommendations (wrapper H2) for long-form types
7. Change Summary (refreshes only)
8. Editor Notes (always last, every content type including short-form; includes the phone scan result line and never writes out a phone number or email): label line "Editor Notes: for the editor only, do not publish", then the Step 5B Source Log (each source, reached or not, what was found, reason if not reached), the "E-E-A-T Evidence Used" table (Signal | Letter | Placed in | Source), the remaining gaps with the sources checked for each, source conflicts, and removed claims. Use the label style and a light grey table shading (ShadingType.CLEAR) so it is visually distinct from the content. It is an internal note, not an E-E-A-T section of the content (Rule O).

The structure of the chosen template decides the content order in item 3. The list above only
places the wrapper elements around it.

## File naming and saving

Brand_Name_Content_Type_Primary_Keyword.docx, spaces replaced by underscores, title case for
brand and type, and the type written without the word "page" (Service, Location, Landing,
Homepage becomes Home, Product, Collection, Blog, Pillar, Comparison, Case_Study, Press_Release,
Questions_Hub, Glossary, GMB_Post, Social_Posts, Meta_Update, Refresh).

Save to /mnt/user-data/outputs/ and present with present_files when both exist (Claude.ai).
Otherwise save to ./outputs/ in the working directory and report the full path.
