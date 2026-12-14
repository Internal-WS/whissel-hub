# Whissel Hub: notes for Claude

The agency's internal hub plus a client portal. Read `README.md` first for the layout and setup.

## Stack
Next.js 15 (App Router, TypeScript, server actions), PostgreSQL with Drizzle, NextAuth 5 (email links through Resend),
Tailwind 4, pnpm. No Supabase. Hosted on a Contabo VPS (Caddy + systemd), deployed with `git pull` on the server.

## Commands
- `pnpm dev`: run locally at http://localhost:3000 (needs PostgreSQL and `.env`; without `RESEND_API_KEY` the sign-in link is printed in the terminal)
- `pnpm db:migrate` / `pnpm db:seed` (sample data, **local only, never on the server**)
- Before every commit: `pnpm typecheck && pnpm lint && pnpm build`
- `pnpm jobs:nightly [--client=<slug>] [--only=gsc,ga4,google,meta]`: the nightly data pull (`src/jobs`, setup in `docs/connect-apis.md`)
- Schema change: edit `src/db/schema.ts`, then `pnpm db:generate` (writes `drizzle/NNNN_*.sql`), then `pnpm db:migrate`. Commit the migration files.

## Where things are
- `src/app/agency`, `src/app/seo`, `src/app/marketing`: the three team hubs. `src/app/portal/[slug]`: the client portal.
- `src/views`: pages both hubs share (deliverable page, lists, calendar, plan, publishing, tasks, analytics, ads, report). Route files are thin wrappers.
- `src/actions`: server actions (`work.ts` deliverables/QA/tasks/strategy, `leads.ts`, `portal.ts`). Agency actions live next to their pages.
- `src/lib/aiReview.ts`: the AI check (the "AI checker" button on the Strategy tab makes a short brief; each deliverable is checked against it when it's sent to Mark, or with "Check with AI"). Needs `ANTHROPIC_API_KEY`.
- `src/jobs`: the nightly pull (Search Console, GA4, Google Ads, Meta). Runs outside Next.js with its own DB connection, so it must not import `server-only` modules. Scheduled by `deploy/whissel-jobs.timer`.
- Image library: `src/lib/library.ts` (files: checked by their bytes, resized to WebP with sharp, ~600px previews, saved under `UPLOADS_DIR/library/<clientId>`), served only to signed-in people by `src/app/media/library`. Data in `src/lib/libraryData.ts`, actions in `src/actions/library.ts`, UI in `src/components/library`.
- `src/lib/workflow.ts`: the only place a deliverable's status changes.
- `src/lib/perm.ts` (`requireAgency`, `requireAdmin`, `requireClientAccess`), `src/lib/portal.ts` (what a client may see).

## Rules that must not break
- **Every server action checks permissions first** (`requireAgency` / `requireAdmin` / portal membership). Pages are not the security boundary; actions are.
- **QA order:** SEO = writer → Mark (first reviewer, checklist) → Jaden (final reviewer) → client → published. Marketing = writer → Diego (marketing reviewer, checklist) → client. Clients with approval turned off skip the client step. Status changes go through `src/lib/workflow.ts` and are logged in `status_log` (undo within 10 minutes).
- **Clients only see work past internal QA** (`VISIBLE` in `src/lib/portal.ts`), never `internal` comments, team-only strategy sections, spam leads, lead notes or AI notes (`ai_reviews`). Viewers can't approve; approvers can.
- While a client's onboarding steps are open, their portal shows only the onboarding page. Onboarding answers must never contain passwords (refused in `answerStep`).
- Secrets live only in `.env` on the server. Never commit `.env`, API keys, tokens or real client data.
- Lead intake (`/api/leads?c=<slug>&k=<key>`) checks the client's secret key with a constant-time compare and flags spam rather than dropping it.
- CSV downloads guard against spreadsheet formulas (cells starting with `= + - @`).

## Style
- Plain, short UI text in Canadian English. Times in America/Toronto.
- After a change, redirect with `?ok=` / `?err=` (use `withFlash` from `src/lib/flash.ts`); the Toast shows it.
- Reuse the shared components (`src/components`) and CSS classes in `src/app/globals.css` (`panel`, `stat`, `pill`, `btn`, `table`, `chips`).

## Decisions so far
- The agency's existing data lives in **Google Sheets**, not a database. Bringing it in = import screens (leads already have one on each client's Leads tab; clients and content plans still need one).
- **Data sources for the nightly jobs (not built yet):** free official APIs first (Search Console, GA4, Google Ads, Meta, Google Business Profile, AIclicks, Search Atlas for backlinks), **DataForSEO as the fallback** when a source isn't connected, fails or has no data (SERP ranks, keyword volume, LLM mentions, reviews, backlinks, traffic estimates). Store the source on every number, label estimates, never mix estimates into real totals, and cap DataForSEO spend per day.

## Still to do
1. Import screens for clients and content plans from the Google Sheets.
   (The image library is done; it needs a writable `UPLOADS_DIR` on the server.)
2. Nightly jobs: Search Console, GA4, Google Ads and Meta are done (`src/jobs`). Still to add: AIclicks, TikTok, and the DataForSEO fallback (a `source` column on stored numbers, tables for keyword rankings, keyword stats and API usage/spend; ranks on deliverable pages and Analytics, search volume on the Plan page).
3. Meta and Google lead-form webhooks (website forms already work).
4. The connection for Grok and the writer to publish to WordPress.
5. Sentry. (Images are stored on the server's disk under `UPLOADS_DIR`; back that folder up with the database.)
