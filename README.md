# Whissel Hub (Next.js)

The Whissel Strategies hub, rebuilt in Next.js. Done so far: the **foundation**, the **Agency Hub**, the **SEO Hub**, the **Marketing Hub** and the **client portal**.

**Stack:** Next.js 15 (App Router) · TypeScript · NextAuth v5 (email sign-in links) · Drizzle ORM · PostgreSQL · Tailwind CSS 4 · pnpm · Resend

## What's in it

| Area | Where |
|---|---|
| Sign-in with one-time email links, only for people already added | `src/auth.ts`, `src/app/login` |
| Roles and access checks (team, admin, reviewers, client approver/viewer) | `src/lib/perm.ts` |
| Database tables | `src/db/schema.ts` (migrations in `drizzle/`) |
| Agency Hub: All clients, Analytics, Pipeline, Onboarding | `src/app/agency` |
| Client account: Overview, Onboarding, Settings, Connections, Portal access | `src/app/agency/clients/[slug]` |
| SEO Hub: Clients, Quality Assurance, Publishing, Tasks | `src/app/seo` |
| SEO client pages: Overview, Analytics, Deliverables (calendar and a list per type), Plan, Strategy | `src/app/seo/clients/[slug]` |
| A deliverable: the article, edit form, QA checklist, comments, tasks, history, undo | `src/app/seo/items/[id]` |
| Marketing Hub: Clients (ad spend), Quality Assurance (Diego), Publishing, Leads, Tasks | `src/app/marketing` |
| Marketing client pages: Overview, Ads running, Landing pages, Leads (+ import, CSV), Report, Creative, Plan | `src/app/marketing/clients/[slug]` |
| Client portal: Dashboard, Review (approve or ask for changes), Analytics, Strategy, Marketing (ads, report, leads), Onboarding | `src/app/portal/[slug]` |
| What a client login may see (only work past internal QA; onboarding first while their steps are open) | `src/lib/portal.ts`, `src/actions/portal.ts` |
| Pages both hubs share (a deliverable, lists, calendar, plan, publishing, tasks) | `src/views` |
| Website forms and Zapier send leads to `POST /api/leads?c=<client>&k=<key>` | `src/app/api/leads/route.ts` |
| QA rules: writer → Mark → Jaden → client (SEO), writer → Diego → client (Marketing) | `src/lib/workflow.ts` |
| Changes (server actions, every one checks the role first) | `src/app/agency/**/actions.ts`, `src/actions` |
| Shared look: header, hub switcher, tables, stat boxes, pills, tabs | `src/components`, `src/app/globals.css` |

Every page and action checks permissions on the server (`requireAgency`, `requireAdmin`, `requireClientAccess`).
Client logins can't open Agency Hub pages or other clients' accounts.

## Run it locally

```bash
pnpm install
cp .env.example .env          # set DATABASE_URL and AUTH_SECRET (openssl rand -base64 32)
pnpm db:migrate               # create the tables
pnpm db:seed                  # sample clients, team logins and made-up numbers (local only)
pnpm dev
```

Open http://localhost:3000 and sign in as `jaden@whisselstrategies.com` (admin). Without `RESEND_API_KEY`,
the sign-in link is printed in the terminal instead of emailed. Sample client logins: `sam@example.com` (approver, two accounts),
`chris@example.com` (viewer) and `pat@example.com` (a client still onboarding).

## Deploy (VPS)

1. PostgreSQL on the server (or a managed one). Set `DATABASE_URL`.
2. Set `AUTH_SECRET`, `AUTH_URL` (the site address), `RESEND_API_KEY`, `EMAIL_FROM` (a domain verified in Resend),
   (`CURRENT_HUB_URL` is no longer needed).
3. `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm build && pnpm start`
   (behind Caddy or Nginx for HTTPS; Coolify or Docker + PM2 to keep it running).
4. Connect the data sources and turn on the nightly pull: see `docs/connect-apis.md`.
5. Back up the database nightly to storage off the server.

## Database changes

Edit `src/db/schema.ts`, then `pnpm db:generate` (writes a migration in `drizzle/`) and `pnpm db:migrate`.

## Still to come

- SEO Hub extras: the bot API for the writer and Grok (WordPress)
- Marketing Hub extras: Meta and Google lead-form webhooks (the website-form address is done)
- Nightly jobs: AIclicks, TikTok; lead intake webhooks (Search Console, GA4, Google Ads and Meta are done: `pnpm jobs:nightly`, setup in `docs/connect-apis.md`)
- Moving the data over from the current hub (Supabase)
- Sentry (`SENTRY_DSN` is reserved in `.env.example`)
