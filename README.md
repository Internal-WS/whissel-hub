# Whissel Hub

The Whissel Strategies hub: the **Agency Hub**, the **SEO Hub**, the **Marketing Hub** and the **client portal**, in one Next.js app.

**Stack:** Next.js 15 (App Router) · TypeScript · NextAuth v5 (username and password) · Drizzle ORM · PostgreSQL ·
Tailwind CSS 4 · Tiptap (article editor) · file storage on disk or S3 · Sentry (optional) · pnpm

## What's in it

| Area | Where |
|---|---|
| Sign-in with username and password (scrypt hashes, lockout after repeated failures, new passwords changed at first sign-in) | `src/auth.ts`, `src/lib/password.ts`, `src/lib/login.ts`, `src/app/login`, `src/app/account` |
| Users, for super admins: create, edit, deactivate, delete, reset passwords, roles, page access, client access, history | `src/app/agency/users`, `src/lib/accounts.ts`, `src/lib/audit.ts` |
| Page access: each team member's level (none, view, edit, sign off) on each page, and the presets from the SEO SOP | `src/lib/access.ts`, `src/app/agency/users/access` |
| Roles and access checks (super admin, team, reviewers, client approver/viewer) | `src/lib/perm.ts` |
| Database tables | `src/db/schema.ts` (migrations in `drizzle/`) |
| Agency Hub: All clients, Analytics, Pipeline, Onboarding, Users | `src/app/agency` |
| Client account: Overview, Onboarding, Settings, Connections, Portal access | `src/app/agency/clients/[slug]` |
| SEO Hub: Dashboard, My work (with QA), Content writing, Publishing, Reports, Tasks | `src/app/seo` |
| SEO client pages: Overview, Analytics, Deliverables (calendar and a list per type), Plan, Strategy | `src/app/seo/clients/[slug]` |
| A deliverable: the article, edit form, files, QA checklist, comments, tasks, history, undo | `src/views/ItemPage.tsx` |
| Article editor (Tiptap): headings, bold, italic, links, lists, quotes, tables, images with position, size and alt text | `src/components/ArticleEditor.tsx`, `src/lib/articleSchema.ts` |
| How articles are stored, cleaned and shown the same way to the team, reviewers and clients | `src/lib/article.ts`, `src/components/Article.tsx` |
| Files: image library, images from Google Docs and attachments, each with a database record, on disk or in S3 | `src/lib/storage.ts`, `src/lib/files.ts`, `src/app/files`, `src/app/media` |
| Marketing Hub: Clients (ad spend), Quality Assurance (Diego), Publishing, Leads, Tasks | `src/app/marketing` |
| Marketing client pages: Overview, Ads running, Landing pages, Leads (+ import, CSV), Report, Creative, Plan | `src/app/marketing/clients/[slug]` |
| Client portal: Dashboard, Review (approve or ask for changes), Analytics, Strategy, Marketing (ads, report, leads), Onboarding | `src/app/portal/[slug]` |
| What a client login may see (only work past internal QA; onboarding first while their steps are open) | `src/lib/portal.ts`, `src/actions/portal.ts` |
| Website forms and Zapier send leads to `POST /api/leads?c=<client>&k=<key>` | `src/app/api/leads/route.ts` |
| QA rules: writer → Mark → Jaden → client (SEO), writer → Diego → client (Marketing) | `src/lib/workflow.ts` |
| Changes (server actions, every one checks permissions first) | `src/app/agency/**/actions.ts`, `src/actions` |
| Nightly data pull: Search Console, GA4, Google Ads, Meta, Google Sheets and Docs | `src/jobs` |
| Claude and Grok connector: the team's bots read plans and save drafts, live URLs, indexing checks and notes as the person who connected them (sign-in on the hub's own page) | `src/lib/connector.ts`, `src/lib/oauth.ts`, `src/app/mcp`, `src/app/oauth`, `docs/connector.md` |
| Error reporting (Sentry), filtered so passwords, form contents, cookies and keys are never sent | `src/instrumentation.ts`, `src/lib/sentryOptions.ts` |
| Moving the data to another database | `scripts/data-migration.ts`, `docs/data-migration.md` |

Every page and action checks permissions on the server (`requirePage` and `requireAccess` for page access, `requireAgency`,
`requireSuperAdmin`, `requireClientAccess`). Team members only see the pages set for them in **Agency Hub → Users → Page
access**; super admins see everything. Client logins can't open hub pages or other clients' accounts. How the SEO team
works, and what is planned next: `docs/SEO-SOP-SPEC.md`.

## Requirements

- Node.js 20 or newer
- pnpm 9 or newer (`npm install -g pnpm`)
- PostgreSQL 14 or newer, on the server or managed

## Run it locally

```bash
pnpm install
cp .env.example .env          # set DATABASE_URL and AUTH_SECRET (openssl rand -base64 32)
pnpm db:migrate               # create the tables
pnpm db:seed                  # sample clients, logins and made-up numbers (local only, never on a server)
pnpm dev
```

Open http://localhost:3000 and sign in as `jaden` (super admin) with the password `pnpm db:seed` printed, or the one
in `SEED_PASSWORD`. Every sample login has that password: `mark`, `diego` and `alex` (team), and the client logins `sam`
(approver, two accounts), `chris` (viewer) and `pat` (a client still onboarding, who must choose a new password).

Before every commit: `pnpm typecheck && pnpm lint && pnpm build`.

## Install on a server

These steps are for an Ubuntu VPS with Caddy and systemd. Other setups need the same pieces.

1. **Software:** Node.js 20+, pnpm, PostgreSQL (or a managed database) and Caddy. Create a user to run the hub,
   e.g. `whissel`.
2. **Database:** create an empty database and a user that owns it, e.g.
   `sudo -u postgres createuser -P hub && sudo -u postgres createdb -O hub hub`.
3. **Code:** `git clone <repo> /srv/whissel-hub`, owned by the `whissel` user.
4. **Settings:** `cp .env.example .env && chmod 600 .env`, then fill it in. Each setting is explained in the file.
   - Required: `DATABASE_URL`, `AUTH_SECRET` (`openssl rand -base64 32`) and `AUTH_URL` (`https://` plus the hub's address;
     the Claude and Grok connector is at that address plus `/mcp`).
   - Files: keep the default (`UPLOADS_DIR`, a folder writable by `whissel`) or use S3 (below).
   - Optional: Sentry, the Google and Meta keys for the nightly pull (`docs/connect-apis.md`), `ANTHROPIC_API_KEY` for the AI check.
5. **Build:** `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm build`
6. **First login:** `pnpm users create --username=<you> --email=<you@…> --role=super_admin` asks for a password.
   Add everyone else in the hub (**Agency Hub → Users**). New logins choose their own password the first time they sign in.
7. **Keep it running:** copy `deploy/whissel-hub.service` to `/etc/systemd/system/`, then
   `sudo systemctl daemon-reload && sudo systemctl enable --now whissel-hub`.
8. **HTTPS:** in `/etc/caddy/Caddyfile`:
   ```
   hub.example.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```
   then `sudo systemctl reload caddy`. Don't let Caddy serve `UPLOADS_DIR`: the hub checks who may see each file.
9. **Nightly pull:** copy `deploy/whissel-jobs.service` and `deploy/whissel-jobs.timer` to `/etc/systemd/system/`, then
   `sudo systemctl enable --now whissel-jobs.timer` (setup of the APIs: `docs/connect-apis.md`).
10. **Backups:** back up the database (`pg_dump`) and `UPLOADS_DIR` (if files are on disk) every night, to storage off the server.

**Updating:** `git pull && pnpm install --frozen-lockfile && pnpm build && pnpm db:migrate && sudo systemctl restart whissel-hub` (build before migrating: the running version keeps working until the restart, even when a migration removes columns)

**Page access (migration 0014):** existing team members keep what they could do before; admins become team members with
All clients: Edit (the admin role is gone). Adjust each person afterwards in **Agency Hub → Users → Page access**.

**Workflows (migration 0015):** adds the SEO workflows (Content creation, Content refresh, GBP posts) and puts every SEO
deliverable on one. Deliverables in QA keep their place: Mark's queue becomes QA2 and Jaden's becomes Final QA, and the
people ticked as first and final reviewer become the people for QA2 and Final QA. QA1 starts as anyone with QA: Sign off
except the writer. Check them in **Agency Hub → Workflows**.

**Strategy and monthly report QA (migration 0016):** adds the Strategy and Monthly report workflows (QA1 is Mercy for
strategies and Darcy for reports, if those logins exist; QA2 and Final QA copy the content workflow's people) with their
checklists. Every strategy with text becomes version 1, approved, so client portals keep showing it. Team members with
Strategy: Edit get Monthly reports: Edit; those with Client approvals: Edit get View.

**Claude and Grok connector (migration 0017):** adds the connector's tables. Nobody can use it until a super admin turns
on Claude and Grok connector in their Page access (super admins already can). How the team connects, and the lines to
paste into their bots: `docs/connector.md`.

**Coming from an older version** (email sign-in links): `pnpm db:migrate` makes every admin a super admin and drops the
email sign-in tables. Nobody has a password yet: set yours with `pnpm users password <username>`, then reset the others'
in **Agency Hub → Users**. Resend and its settings are no longer used.

## Files on disk or in S3

Uploaded files go through one storage layer (`src/lib/storage.ts`) and each has a row in the `files` table. By default they're
saved under `UPLOADS_DIR` on the server. To use S3:

1. Create a private bucket (public access blocked) and an IAM user allowed only `s3:GetObject`, `s3:PutObject`,
   `s3:DeleteObject` and `s3:ListBucket` on it.
2. In `.env`: `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (and `S3_ENDPOINT` for S3-compatible storage).
3. Copy the files already saved: `pnpm storage:to-s3` (preview), then `pnpm storage:to-s3 --write`.
4. Set `STORAGE_DRIVER=s3` and restart the hub.

Files are only ever handed out after the hub checks who's asking: a short-lived signed link, or streamed by the hub
with `S3_SERVE=proxy`.

## Error reporting (Sentry)

Optional. Set `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` (same value) and rebuild. Server errors, browser errors and the
nightly job are reported, and the job also runs as a Sentry monitor that warns when a night's run fails or doesn't
happen. Passwords, form contents, cookies, keys in addresses and who is signed in are never sent
(`src/lib/sentryOptions.ts`). For readable stack traces, also set `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`:
source maps are then uploaded during `pnpm build`.

## Commands

| Command | What it does |
|---|---|
| `pnpm users list` · `create` · `password` · `unlock` · `role` | Logins from the server's command line (the first super admin, or when nobody can sign in) |
| `pnpm jobs:nightly [--client=<slug>] [--only=gsc,ga4,gbp,google,meta,sheets,docs] [--months=13]` | The nightly data pull, run by hand (`--months` fills in past months of the SEO report's numbers) |
| `pnpm sheets:import` · `pnpm docs:import` · `pnpm strategy:import` | Bring deliverables, article text and strategies in from Google Sheets and Docs (preview first, `--write` to save) |
| `pnpm docs:fix-headings` | One-off: moves the title of articles imported before the H1 field into the H1, and their headings up a level (preview first, `--write` to save) |
| `pnpm storage:to-s3 [--write]` | Copy the saved files from disk to the S3 bucket |
| `pnpm data:export` · `pnpm data:import --from=<folder> [--write]` | Move all the data to another database, keeping every link (`docs/data-migration.md`) |
| `pnpm db:generate` · `pnpm db:migrate` | Database changes: edit `src/db/schema.ts`, generate a migration in `drizzle/`, apply it. Commit the migration files |

## Still to come

- Import screens for clients and the marketing content plans (from the Google Sheets)
- Nightly jobs: TikTok, and DataForSEO as the fallback, plus rankings and backlinks for the monthly SEO report (the names of their settings are already in `.env.example`)
- Meta and Google lead-form webhooks (website forms already work)
- Publishing to WordPress for the writer and Grok
