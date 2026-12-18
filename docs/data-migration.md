# Moving the data

How the agency's existing data maps into the hub's database, and how to move a hub database to another server
(for example to the production database) without breaking any links between records.

**The export files hold client data, password hashes and the keys websites use to send leads.** Keep them off email,
chat, shared drives and git (`/migration-data/` is ignored), and delete them once the import has been checked.

## Where the data is

| What | Where it lives now | How it gets into the hub |
|---|---|---|
| SEO deliverables (topics, keywords, months, statuses, doc and live links) | Mark's Progress Sheets in Google Sheets | `pnpm sheets:import` (and nightly while `SHEETS_SYNC=on`) |
| Article text, meta title and description, slug, images | Each deliverable's Google Doc | `pnpm docs:import` (and nightly from `DOCS_FROM` on) |
| SEO strategies | A Google Doc per client | `pnpm strategy:import --client=<slug> --doc=<link>` |
| Leads from before the hub | The lead tracker sheet, one tab per client | Paste on the client's **Leads → Import** page |
| Clients and their settings | Not in a sheet the hub can read | Added in the hub (**Agency Hub → + Add client**) |
| Marketing content plans | Google Sheets | No import yet (see *Still to do* in `CLAUDE.md`) |
| Everything made in the hub since (QA, comments, approvals, tasks, users, images, attachments) | The hub's PostgreSQL database | Already there; moved with `pnpm data:export` / `pnpm data:import` |
| Uploaded files (image library, Docs images, attachments) | `UPLOADS_DIR` on the server's disk, or the S3 bucket | Copied with the folder, or `pnpm storage:to-s3` |

The imports never overwrite work done in the hub: a deliverable edited in the hub after the last sync only gets its
empty fields filled, and its status follows the sheet only until someone changes it in the hub.

### Google Sheets → deliverables (`content_items`)

Code: `src/jobs/sheets.ts` (reading) and `src/jobs/sheetsSync.ts` (saving). The master sheet (`SHEETS_MASTER_ID`)
links every client's Progress Sheet on its "Progress Sheet" tab. A client's name must match exactly one hub client on
its first six letters.

| In the Progress Sheet | Column in `content_items` |
|---|---|
| The tab (Blog…, Location Pages…, Service…, Products…) | `kind`. Tabs holding logins (Backlink Submission, Citation Builder…) are never read |
| Month (merged cells carry down; the year comes from the row order) | `period` (the first of the month) |
| Status (To do, Needs review, Final QA, Client approval, Approved, Scheduled, Optimized, Implemented / Posted / Indexed…) | `status` (planned, internal_qa, final_qa, client_review, approved, scheduled, optimized, published…) |
| Main page / Category | `category` |
| Keyword, Cities, Locations, Area, Services, Topic | `keyword` |
| Title, Sub-page, Blog post, Content | `title` |
| Back up Files (the Google Doc link) | `doc_url` |
| Live URL | `live_url` |
| Index | `index_status` |
| Refresh | `refresh_status` |
| The tab and the row's cells | `import_key` (finds the row again on the next sync), `imported_at` |
| GMB Calendar / GMB Posting tab: one block of four posts per month | GBP deliverables: post text, CTA, linked page, post link, status, month, `slot` 1–4 |

Status changes made by the sync are logged in `status_log` with `via = 'sheets'`.

### Google Docs → article text

Code: `src/jobs/docs.ts`. For each deliverable with a `doc_url`, from the month in `DOCS_FROM` on: the doc's title
(its first Heading 1) becomes `h1`, the page's headline, and the rest of the doc becomes `content` (Markdown in the hub's
headings: the doc's Heading 2 is stored as `#`, which the hub shows as an H2), plus `meta_title`, `meta_description` and
`url_slug`. A tab named like "Refreshed" is used instead of the first tab. Images are saved once under
`UPLOADS_DIR/images/<deliverable>/`, each with a row in `files` (purpose `doc_image`). When someone saves an article in
the hub's editor, its editor copy goes in `content_json` and the Markdown in `content` is kept in step.

Older months: `pnpm docs:import --from=2025-02 --to=2026-10 --undated` (`--undated` adds deliverables with no month),
previewed first, then again with `--write`. Articles imported before the H1 field (migration 0018) kept the doc's title
at the top of the article and every heading a level too small: `pnpm docs:fix-headings` moves the title into `h1` and the
headings up a level (preview first, `--write` to save). It skips articles saved in the hub's editor and lists them to fix
by hand. Both are one-offs, not run yet (CLAUDE.md, Still to do); nothing needs running again after the data moves,
because `h1` moves with the rest.

### Lead tracker → `leads`

Code: `src/lib/leads.ts`. Paste a client's tab including the header row:

| Sheet column | Column in `leads` |
|---|---|
| Date / Date Received / Submitted / Timestamp | `received_at` |
| Name, Email, Phone | `name`, `email`, `phone` |
| Message / Comments / Details / Notes | `message` |
| Campaign, Source | `campaign`, `source` |
| Any other column | `fields`, under its own header |

Leads already imported are skipped. Likely spam is flagged, never dropped.

## The tables and how they link

Every table and its links, as `pnpm data:export` writes them, parents first. "→" means the table points at that one.

**People and access**
- `users`: everyone who signs in. Team members have an `agency_role` (super_admin or team); client logins have none.
  Holds `username` and `password_hash` (scrypt; never the password).
- `client_members` → clients, users: which client logins see which client, as viewer or approver.
- `audit_log` → users: who created, changed, locked or removed whom, and password resets.

**Clients**
- `clients`: one per client, with portal and approval settings, data source IDs (Search Console, GA4, Business
  Profile, Google Ads, Meta, TikTok) and `lead_key`, the secret in the website form's lead address.
- `onboarding_steps` → clients, users · `pipeline_deals` → clients, users

**Deliverables**
- `content_items` → clients, users, workflows, workflow_steps: every deliverable (articles, pages, GBP posts, ads, videos,
  graphics), with the workflow, version and step an SEO deliverable is on.
- `status_log` → content_items, users: every status change, for the History and the 10-minute undo.
- `item_events` → content_items, users: the rest of each deliverable's History (added, edited fields, team notes, images,
  files, live URL), with `via` naming the app when it came through the Claude and Grok connector. Team only.
- `qa_reviews`, `approvals`, `comments`, `ai_reviews` → content_items, clients, users
- `qa_checklists`: the checklist for each deliverable type and QA step (`qa1`, `qa2`, `marketing`), and for strategies
  and monthly reports (kinds `strategy` and `report`). Standalone; migrations 0001, 0015 and 0016 add the defaults.
- `content_images` → content_items, library_images: library photos chosen for a deliverable.
- `content_attachments` → content_items, files, users: files attached to a deliverable, and whether the client sees them.

**Workflows** (migration 0015 adds Content creation, Content refresh and GBP posts, 0016 Strategy and Monthly report,
with fixed ids)
- `workflows` · `workflow_versions` → workflows, users · `workflow_steps` → workflow_versions (each step's people are in
  `owner`) · `workflow_transitions` → workflow_versions, workflow_steps

**Strategy**
- `strategy_sections` → clients, users · `strategy_revisions` → strategy_sections, users
- `strategy_comments` → strategy_sections, clients, users · `strategy_briefs` → clients, users (the AI checker's brief)
- `strategy_rounds` → clients, workflows, users: each version of a strategy sent through its workflow, with the copy of
  its sections (`sections`) that QA and the client read.

**Monthly reports**
- `seo_reports` → clients, workflows, users: one per client and month, with the numbers saved when it was started
  (`figures`), the overview (`commentary`), the notes under each section and the next steps (`notes`), and when it went
  into the portal and was sent.
- `workflow_log` → clients, users: the History of strategies and monthly reports (sent on, passed, sent back, the
  client's answer). Team only.

**Images and files**
- `files` → clients, users: one row per stored file. `storage_key` is its place in `UPLOADS_DIR` or the bucket
  (`library/…`, `images/…`, `files/…`).
- `library_images` → clients, files, users · `image_tags` → clients · `library_image_tags` → library_images, image_tags

**Leads and tasks**
- `leads` → clients, users · `tasks` → clients, content_items, users

**Claude and Grok connector** (migration 0017, `docs/connector.md`)
- `oauth_clients`: the apps that registered with the hub (Claude, Grok) and the addresses they send people back to.
- `app_connections` → oauth_clients, users: each person's connection from an app, and when and by whom it was ended.
- `oauth_codes` → oauth_clients, users, app_connections: one-time sign-in codes (5 minutes).

These hold only sha256 hashes of the apps' secrets, codes and tokens. Connections keep working after a move only if the
hub keeps the same `AUTH_URL`; to make everyone connect again instead, leave them out:
`pnpm data:export --skip=oauth_codes,app_connections,oauth_clients`.

**Numbers from the nightly pull** (they can also be pulled again from the APIs)
- `analytics_daily`, `page_metrics`, `seo_monthly` (the monthly SEO report's numbers), `gbp_daily`, `gbp_locations_current`,
  `ad_metrics_daily`, `ads_current`, `report_monthly` → clients

Ids are kept as they are, so every link still holds after a move: `content_items.client_id` still points at the same
client, and an image's address in an article still finds its file.

## What Phase 1 changed in existing data

`pnpm db:migrate` makes these changes (migrations 0011 and 0012). It's all done in place; no export is needed for it.

- Everyone who was an admin is now a **super admin** (only super admins manage people and passwords).
- Sign-in is by **username and password**. Existing people keep their accounts but have no password until one is set:
  `pnpm users password <username>` on the server (add `--generate` for a random one, shown once), or from
  **Agency Hub → Users**. The email sign-in tables (`accounts`, `sessions`, `verification_tokens`) and the
  `users.email_verified` and `users.image` columns are dropped.
- New tables: `files` (with a row added for every library photo and preview already saved), `content_attachments`,
  `audit_log`; new column `content_items.content_json`.
- Images saved from Google Docs before Phase 1 have no `files` row. They're still shown, and `pnpm storage:to-s3` still
  copies them, because both go by what's in storage.

## Moving to a new database

Staying on the same database? Then `pnpm db:migrate` is all it takes. These steps are for moving the data to another
PostgreSQL server, such as a managed production database.

**On the current server**

1. Update it to the same code the new server will run: `git pull`, `pnpm install --frozen-lockfile`, `pnpm db:migrate`.
2. Optional but cleanest: stop the hub and the nightly job, so nothing changes after the export
   (`sudo systemctl stop whissel-jobs.timer`, then the hub's own service). The export reads one consistent snapshot,
   but anything saved after it won't be in the new database.
3. Export:
   ```bash
   pnpm data:export            # → migration-data/<date-time>/
   ```
   It lists the row count of every table. Add `--skip=<table>` to leave out a table nothing links to (for example
   `audit_log`). Fix any data in the hub before exporting: the import refuses files that were changed.
4. Copy the folder to the new server over SSH, for example `scp -r migration-data/2026-12-16-0930 new-server:/srv/whissel-hub/migration-data/`.

**On the new server**

5. Create an empty database and a user for it, and put its address in `DATABASE_URL` in `.env`.
6. Create the tables with the same code version: `pnpm db:migrate`.
7. Check, then load:
   ```bash
   pnpm data:import --from=migration-data/2026-12-16-0930            # preview: checks, changes nothing
   pnpm data:import --from=migration-data/2026-12-16-0930 --write    # loads it
   ```
   The preview checks that every file is exactly as exported (checksums), that both databases are at the same
   migration, and that the new database is empty. It shows the row counts on both sides. The only rows allowed in
   advance are the starting rows the migrations add (the default QA checklists and the SEO workflows); the export's
   version replaces them.
   `--write` loads everything in one transaction: if anything fails, nothing is saved. Then it checks every count
   and moves the id counters past the loaded rows.
8. Move the uploaded files (below).
9. Set the rest of `.env` (see `.env.example`), build and start the hub, then sign in and check a few things: the
   client list, a deliverable with images, an attachment download, a client's leads.
10. Delete the export folder on both servers (`rm -rf migration-data/<folder>`). From now on, back up the new database
    (`pg_dump`) and the files.

People keep their usernames and passwords. If the new server has a different `AUTH_SECRET`, everyone signs in again once.

To start over after a successful import, drop and recreate the new database, run `pnpm db:migrate`, and import again.
The import never loads into a database that already has data, so it can't mix two hubs or undo work done since.

## Moving the uploaded files

The database only holds each file's `storage_key`; the files themselves are moved separately.

- **Still on disk:** copy the whole `UPLOADS_DIR` folder, keeping its layout, and point `UPLOADS_DIR` at it on the new
  server. For example `rsync -a old-server:/srv/whissel-hub/storage/ /srv/whissel-hub/storage/`. It must be writable by
  the hub and the nightly job, and never served directly by Caddy.
- **To S3:** on the server that has the files, put the `S3_*` settings and the AWS keys in `.env` (see `.env.example`), then
  ```bash
  pnpm storage:to-s3            # preview: files on disk, already in the bucket, to copy, and any in the database but missing
  pnpm storage:to-s3 --write    # copies what's missing (never overwrites without --overwrite)
  ```
  Then set `STORAGE_DRIVER=s3` on the hub. The keys stay the same, so nothing in the database changes.

## The export files

- `<table>.json`: what the import loads. A JSON array with one row per line, every column and id kept. Numbers that
  JavaScript can't hold exactly (`numeric`) are written as text, so they come back unchanged.
- `<table>.csv`: the same rows to look over in a spreadsheet. A cell that starts with `= + - @` gets a `'` in front, so the
  spreadsheet doesn't run it as a formula. The import never reads these.
- `manifest.json`: when and from which database, the migration it was at, and for each table its rows, columns, primary
  key, the tables it links to and the file's checksum.

The code is `scripts/data-migration.ts`. It reads the tables, keys and links from the database itself, so new tables
and columns are included without changes to the script.
