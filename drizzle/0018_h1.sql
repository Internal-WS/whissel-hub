-- The page's H1 headline as its own field on a deliverable. The Google Docs import and the Claude and Grok connector
-- take a # title off the top of an article and put it here (src/lib/article.ts); scripts/fix-doc-headings.ts does the
-- same for articles imported before.
ALTER TABLE "content_items" ADD COLUMN "h1" text;