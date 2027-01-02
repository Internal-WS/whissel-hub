# Whissel Hub: notes for Claude

The agency's internal hub plus a client portal. Read `README.md` first for the layout and setup.

## Stack
Next.js 15 (App Router, TypeScript, server actions), PostgreSQL with Drizzle, NextAuth 5 (username and password, JWT
sessions), Tiptap 3 (article editor), files on disk or in S3, Sentry (optional), Tailwind 4, pnpm, the MCP SDK (the
Claude and Grok connector). No Supabase.
Hosted on a Contabo VPS (Caddy + systemd), deployed with `git pull` on the server.

## Commands
- `pnpm dev`: run locally at http://localhost:3000 (needs PostgreSQL and `.env`; after `pnpm db:seed`, sign in as `jaden` with the password it printed, or `SEED_PASSWORD`)
- `pnpm db:migrate` / `pnpm db:seed` (sample data, **local only, never on the server**)
- Before every commit: `pnpm typecheck && pnpm lint && pnpm build`
- `pnpm test`: the tests in `tests/` (node:test through tsx). They use the local database from `.env` (throwaway rows, deleted after), disk storage in a temp folder (never S3) and a local https server.
- `pnpm jobs:nightly [--client=<slug>] [--only=gsc,ga4,gbp,google,meta,sheets,docs,publish]`: the nightly data pull (`src/jobs`, setup in `docs/connect-apis.md`); last, `publish` marks scheduled SEO deliverables published once their date has come (`src/jobs/publishDue.ts`: with a live URL, or GBP posts)
- `pnpm users list|create|password|unlock|role`: logins from the command line (the first super admin, lockouts). Everything else is in **Agency Hub → Users**.
- `pnpm storage:to-s3 [--write]`: copy saved files from disk to the S3 bucket.
- `pnpm work:tidy [--client=<slug>] [--list] [--write]`: the one-time tidy for the cleaner deliverable flow, after migration 0028 (`src/jobs/workTidy.ts`: approved or scheduled pages with a live URL and Optimized ones → Published, scheduled GBP posts past their date → Published, Writing with no article → Ready to write or Planned; logged in `status_log` with via `tidy`). Preview without `--write`; show the preview before running it on the server.
- `pnpm strategy:plan [--client=<slug>] [--list] [--write]`: puts approved strategies' content calendars into the plan, for
  strategies approved before the hub did it on approval (`src/lib/strategyPlan.ts`). Preview without `--write`.
- `pnpm tasks:catch-up --user=<username> [--write]`: one-time catch-up of a super admin's task board to where the hub is
  (31 Dec 2026; `scripts/tasks-catch-up.ts`, matched by title, safe to run again). Preview without `--write`.
- `pnpm images:from-live [--client=<slug>] [--kinds=blog|all] [--limit=N] [--write]`: photos for live deliverables with none in the hub, from their own live pages (`src/lib/liveImages.ts`: the featured/social image and the post's own photos, not related posts, author box or footer; photos on 3+ of a client's pages left out; WordPress full-size originals first; saved in the library tagged Website, `source_ref` = `site:<url>`, first one featured, History via `live site`). Preview without `--write`; safe to run again. The same run is a button for super admins on
  the Agency Hub's All clients page (**Photos from live pages**: client or every client, blogs or all live pages, Preview or
  Add photos; also on each SEO client's Images tab, for that client only; `src/lib/liveImagesRun.ts` runs it in the hub's background, one at a time, `startLivePhotos` in
  `src/actions/library.ts`, logged in `audit_log`; a restart stops it and starting again carries on).
- `pnpm library:import --client=<slug> | --clients-from-folders --from=s3://bucket/folder/ [--write]`: bulk import photos from another S3 bucket into image libraries (`src/lib/s3Import.ts`, keys in `LIBRARY_IMPORT_S3_*`; folders become tags; preview without `--write`; never twice, via `source_ref`).
- `pnpm ai:skills list|upload <folder> [--skill=<id>]`: upload a skill from the command line (normally done in **Agency Hub → Claude skills**, `docs/ai-writer.md`).
- `pnpm data:export` / `pnpm data:import --from=<folder> [--write]`: move all the data to another database, ids kept (`docs/data-migration.md`).
- Schema change: edit `src/db/schema.ts`, then `pnpm db:generate` (writes `drizzle/NNNN_*.sql`), then `pnpm db:migrate`. Commit the migration files.

## Where things are
- `src/app/agency`, `src/app/seo`, `src/app/marketing`: the three team hubs. `src/app/portal/[slug]`: the client portal.
  The SEO hub's main page is **Dashboard** (`src/app/seo/page.tsx`, Clients page access) with four toggles: Dashboard
  (super admins only, the trackers in `src/views/SeoOverview.tsx`; the default for them), Deliverables (a card per client
  for the month; where everyone else starts), Planning (the planning board, `src/views/PlanBoard.tsx`, for Content
  calendar: Edit or Sign off) and Analytics (Analytics page access). `/seo/dashboard` redirects there.
- `src/views`: pages both hubs share (deliverable page, lists, calendar, plan, publishing, tasks, analytics, ads, report). Route files are thin wrappers.
- `src/actions`: server actions (`work.ts` deliverables/QA/tasks/strategy, `leads.ts`, `portal.ts`). Agency actions live next to their pages.
- `src/lib/aiReview.ts`: the AI check (the "AI checker" button on the Strategy tab makes a short brief; each deliverable is checked against it when it's sent to Mark, or with "Check with AI"). Needs `ANTHROPIC_API_KEY`.
- `src/jobs`: the nightly pull (Search Console, GA4, Google Business Profile, Google Ads, Meta). Business Profile (`gbp.ts`)
  goes straight to Google with the hub's own sign-in, never through a third-party tool; `pnpm gbp:locations` lists the profiles it can reach. Runs outside Next.js with its own DB connection, so it must not import `server-only` modules. On the Docker server the
  hub starts it each night itself when `NIGHTLY=on` (`src/lib/nightly.ts`, after `NIGHTLY_AT`, default 04:30 Toronto; one
  `job_runs` row per night, migration 0025, so it never runs twice; the SEO dashboard shows the last run).
  `deploy/whissel-jobs.timer` is only for a server without Docker (never both). `seoMonth.ts` saves each month's numbers for the monthly SEO report
  (`seo_monthly`; `--months=N` fills in past months).
- Image library: `src/lib/library.ts` (files: checked by their bytes, resized to WebP with sharp, ~600px previews, stored under `library/<clientId>/`), served only to signed-in people by `src/app/media/library`. Data in `src/lib/libraryData.ts`, actions in `src/actions/library.ts`, UI in `src/components/library`.
  `library_images.content_sha256` (migration 0027) is the hash of each file as it came in, so the connector skips exact copies.
  Super admins can import a Google Drive folder's photos on the Images tab (`src/lib/driveImport.ts`: in the background,
  tagged with their subfolder names, HEIC as Google's JPEG copy, each remembered in `library_images.source_ref`,
  migration 0026, so never imported twice). Needs the Google sign-in's Drive read-only access (`pnpm google:token`).
- Client logos: uploaded on the client's Agency Hub Settings (`uploadLogo` / `removeLogo`), `src/lib/logo.ts` (checked by
  their bytes, no SVG, 256px WebP under `logos/<clientId>/`, `files.purpose` = `logo`), served by `src/app/media/logo`
  to the team and that client's logins only; `clients.logo_url` holds `/media/logo/…` (or a pasted https address).
- Files: `src/lib/storage.ts` (one API for disk or S3, `STORAGE_DRIVER`; the same keys either way: `library/…`, `images/<item>/…` for Docs images, `files/<client>/…` for attachments), `src/lib/files.ts` (every stored file gets a `files` row; types checked by their bytes), `src/lib/serveFile.ts` (serving: nosniff, sandbox CSP, signed S3 links). Attachments on deliverables: `src/components/ItemFiles.tsx`, `src/actions/files.ts`, downloads through `src/app/files/[id]`.
- Articles: `src/lib/article.ts` (cleaning editor JSON, Markdown ↔ Tiptap JSON, the H1 and heading helpers), `src/lib/articleSchema.ts` (the editor's schema), `src/components/ArticleEditor.tsx`, and `src/components/Article.tsx`, the one renderer for the team, QA and the portal.
- Sign-in: `src/auth.ts` (Credentials + JWT; bumping `users.session_version` signs someone out everywhere), `src/lib/password.ts` (scrypt), `src/lib/login.ts` (lockout and throttling). People: `src/app/agency/users`, `src/lib/accounts.ts`, `scripts/users.ts`; changes are logged in `audit_log` (`src/lib/audit.ts`).
- Sentry: `src/instrumentation.ts`, `src/instrumentation-client.ts`, `src/sentry.server.config.ts`; what may be sent is decided in `src/lib/sentryOptions.ts`. The nightly job uses `src/jobs/sentry.ts`.
- The status track (`src/lib/seo.ts`, migration 0028): Planned → Ready to write (`ready`, sent from the client's type tabs by
  someone with Content calendar: Sign off; `toReady` / `backToPlan`) → Writing (`drafting`, set by itself when the first
  article or GBP post copy is saved, in the hub, through the connector or by the API writer: `startWriting`) → QA1 → QA2 →
  Final QA → With client → Approved → Scheduled → Published, with Fixes needed (QA) `qa_failed` / Fixes needed (client)
  `changes_requested` when sent back (a QA fail restarts at QA1 when fixed; client changes go back to the client). There
  is no Needs image or Optimized step any more: sending a new page or GBP post to QA1 needs a photo (library or in the
  article; not a refresh), saving the live URL on an approved or scheduled page marks it published (Publishing: Edit),
  and the nightly job publishes scheduled ones on their date. `ai_status` is only the API writer's own notes (writing,
  written, failed; flagged ones go back to Planned with `ai_note`). Marketing keeps "Start creating" by hand. Planning happens on the
  client page and the Plan page: each type tab (Blogs, Location pages…, `src/views/ClientTypeSheet.tsx` → `src/views/MonthSheet.tsx`) has
  a box per month (this month and the next three open, past months folded into a dropdown with a one-line summary),
  search and status filter; rows already signed off (past Planned, except ones the AI failed or flagged) are hidden unless
  Show signed off (`?done=1`) or a filter is on. People with Content calendar access also get an add row under this month and the ones
  ahead (`addTopics`, Edit: keyword, working title, blog intent), "Move N to this
  month" on past months (`closeMonth`) and tick boxes to send planned keywords to Ready to write (`approveIds`, Sign off);
  keyword and blog intent are typed over in their row until writing starts (`saveKeyword`, `saveIntent`). The client
  page's **Choose from strategy** button (`src/views/FromStrategy.tsx`, Edit) lists the strategy calendar's keywords the
  client doesn't have yet, by month (from the last approved `strategy_rounds` copy, or the live sections before there is
  one), and `addFromStrategy` adds the ticked ones in their calendar month (this month if it has passed) with the
  strategy's type, working title, URL slug and blog intent; pages it marks live go on the Content refresh workflow.
  Each open month's add row also has a **From strategy** button (`?m=&t=&back=` on the same page): that type's unplanned
  strategy keywords, the month's own ticked, added to that month. The add row goes once a month reaches the type's
  target, and each month's header has a progress bar (signed off, to sign off, still to plan). Rows end with a View button (Live ↗ when there's a live URL).
  **Plan** (`/seo/plan`, `src/views/PlanSheet.tsx`; reached from the Dashboard's Planning toggle, in the SEO menu only for planners without Clients access; a client's `/plan` redirects there) starts on a progress bar for
  the month across all clients and a card per SEO client (`src/views/PlanBoard.tsx`, also the Dashboard's Planning toggle;
  month picker: a bar for each of four months against the target, each type; clients that need something first), then is the same view with a client picker, type tabs and a **View strategy** button:
  `/seo/plan/strategy?c=` (`src/views/PlanStrategy.tsx`) is the strategy checklist, laid out like the team's sheet: each
  strategy item with a Done tick (live), type, status (Live, Approved or scheduled, In review, Writing, Planned, Not
  started; matched to the hub by keyword), live link, keyword, priority, month and notes; without `c` it's the Summary
  (done, total, % done, blogs and pages per client; the Planning toggle's "Strategy checklist" button). It also shows how many keywords are left (`src/lib/keywordRunway.ts`:
  planned but not written from this month on, plus the strategy's unplanned ones, over the monthly target; GBP posts not
  counted). The SEO dashboard warns about clients with less than 3 months left (`RUNWAY_WARN_MONTHS`).
  **When a strategy is approved** (the client in the portal, the team recording it, or its last check when client approval
  is off), `src/lib/strategyPlan.ts` adds its content calendar's keywords the client doesn't have yet as Planned in their
  calendar months (this month if passed), dated over each month's weekdays away from days that type already uses, logged
  as added by the hub (no person). It runs in a savepoint inside the approval (`planApproved` in `src/lib/docflow.ts`), so
  a failure there never blocks the approval (Sentry gets it). The team still ticks them to send them to Ready to write. Actions in `src/actions/plan.ts`
  and `src/actions/aiWriter.ts`. Marketing's type tabs are still `src/views/TypeList.tsx`. `src/lib/strategyKeywords.ts` (plain module) reads the strategy's
  Markdown tables by their headers (keyword bank, keyword-to-URL map, blog topics, content calendar; competitor, Business
  Profile, tracking, linking and redirect tables skipped) and dates the calendar from "Month 1 = January 2027" (without one, Month 1 is the strategy's own month), also
  from a roadmap's Priority cell ("1 (Month 1)"), and reads tables copied from Google Docs (empty header row, `:-:`).
  Keywords whose type the client doesn't use ("B2B page", "Core page") get a type picker on Choose from strategy;
  approval only plans keywords with a month and a type the client uses.  Ones
  the client already has aren't listed. No Claude API use. **My work** (`src/app/seo/work`, every team member, each
  part gated by page access; it is also where SEO QA lives: the QA tile is the old Quality Assurance page, `QaQueue` in
  `src/views/QaQueue.tsx`, with stage chips, client and month, Start session, others' items and fixes sent back;
  `/seo/qa` forwards there and sessions exit there through `qaHome` in `src/lib/seo.ts`; marketing keeps `/marketing/qa`): Images needed and Fixes needed (nothing is written by hand, so everyone with Edit on that kind sees all of it: drafts at
  Writing waiting for a photo under Images needed, a box per client with a Choose photo button: a pop-up of the client's
  library, `?pick=<itemId>`, whose Save adds the ticked photos and sends the draft to QA1, `photosAndSend`; its **Live site** tab (`&site=`, Image
  library: Edit) reads a page of the client's own website (the live URL, a pasted page, or the home page; `src/lib/siteImages.ts`
  through `src/lib/remoteImage.ts`) and `photosFromSite` saves the ticked ones (at most 10, only ones the page shows) in the
  library tagged Website, remembered by `source_ref` = `site:<url>`, then on the draft and to QA1; work QA or the client sent back, drafts stuck for anything else, and (Publishing: Edit)
  approved work with no publish date, under Fixes needed), QA steps they own,
  and planning in two tiles: **Planning** (Content calendar: Edit) shows what each client is still missing next month, a
  box per client with a line per short type (n of target and a Choose N button: a pop-up, `?pick=<clientId>.<kind>`, of
  that type's unplanned strategy keywords with a live "N of M selected" (`PickCount`), `addFromStrategy`, or boxes to type
  them, `addTopics`; saving comes back and the line goes once the type reaches its target); **Send to writing** (Content calendar: Sign off) is the final send-off: each client's Planned keywords
  (this month, next, and flagged ones) with tick boxes, a blog's intent picker and Send ticked to Ready to write
  (`approveIds`), which hands them to the AI queue on Automations (Ready to write and publishing live there). A count tile per part; the chosen one (`?show=`) opens every deliverable in it below,
  a box per month grouped by client like the QA page (`ByMonth` in `src/components/QueueTable.tsx`). The tiles follow the flow: Planning, Send to writing, Images needed,
  QA, Fixes needed, then tasks; by default Fixes needed opens when there are any, else the first tile with something in it. Super admins also get a Your open tasks tile with their task board, compact
  (`MyTasks` in `src/views/Tasks.tsx`).
- `src/lib/workflow.ts`: the only place a deliverable's status changes. SEO deliverables follow their workflow: tables
  `workflows`, `workflow_versions`, `workflow_steps`, `workflow_transitions` (migration 0015; a trigger keeps
  `content_items.step_id` in line with the status), read by `src/lib/flow.ts` (plain module). Super admins set who does each
  QA step and the checklists in **Agency Hub → Workflows** (`src/app/agency/workflows`).
  Its first view is the **Map** (`src/components/WorkflowMap.tsx`, data in `src/lib/workflowMap.ts`; Settings is
  `?view=settings`): the QA boxes read the live settings (people, checklist length, a step no longer in the workflow),
  the rest is text. **Whenever the deliverable flow changes, update `src/lib/workflowMap.ts` in the same change.**
- `src/lib/events.ts`: a deliverable's History events (`item_events`: added, edited fields, notes, images, files, live URL;
  plain module, the imports use it too). `src/components/History.tsx` shows them with status moves, QA reviews and client
  decisions at the bottom of each deliverable.
- `src/lib/docflow.ts`: strategies and monthly SEO reports going through their workflows (stage 3, migration 0016):
  `strategy_rounds` (each version of a strategy sent on, with the copy of its sections that QA and the client read),
  `seo_reports` (one per client and month: the numbers saved from `src/lib/reportData.ts`, the overview in `commentary`,
  the notes under each section and the next steps in `notes`) and
  `workflow_log` (their History). Actions in `src/actions/docs.ts`, the status panel and History entries in
  `src/components/DocFlow.tsx`, the report itself in `src/components/ReportView.tsx` (team and portal; while it's with the writer the team page
  shows it with a text box in each section).
- Onboarding questionnaire (migration 0020): the questions in `src/lib/questionnaire.ts` (plain module; answers stored by
  key in `client_questionnaires.answers`, so wording can change but keys can't), the form in `src/components/Questionnaire.tsx`,
  actions in `src/actions/questionnaire.ts`. Clients fill it in on their portal's onboarding page (the step with
  `onboarding_steps.kind = 'questionnaire'`, done when they send it); the team reads it, fills it in and copies it as
  Markdown for the strategy on the client's Questionnaire tab. Website questions only when the team ticks them.
  Onboarding is for SEO clients only (template in `src/lib/onboarding.ts`, migration 0021). The portal shows two pages,
  the questionnaire then Access (`sendAccess`). A client's tick on an access step only sets `client_done_at`; the step is
  done (`done_at`) when the team ticks it after checking the connection, or goes back to the client with a `team_note`.
- The Claude API writer (`src/lib/aiWriter.ts`, `docs/ai-writer.md`, migration 0023): planned SEO keywords (not GBP posts)
  moved to Ready to write on a client's type tab (actions in `src/actions/aiWriter.ts`) by someone with Content calendar: Sign off are the writer's while `AI_WRITER=on`. A
  loop in the hub's own server (started from `src/instrumentation.ts` when `AI_WRITER=on`) writes one at a time with the
  writing skill chosen in **Agency Hub → Claude skills** (`src/app/agency/skills`, `src/lib/skills.ts`, migration 0024:
  super admins upload a skill's folder or .zip, each upload a version stored in `ai_skill_versions` and sent to the Claude
  API, choose the one for writing and its version; falls back to `AI_SKILL_WRITING`), web search and the client's other deliverables for the cannibalization check,
  as the person who approved it (`approved_by`), then `finishFirstDraft` (`src/lib/firstDraft.ts`, shared with the
  connector): Writing, library photos by tags, QA1, the AI check. Flagged (cannibalization) ones go back to Planned with
  `ai_note` on the client's type tab; failed ones stay Ready to write with the reason (Retry, or write by hand on Content writing). Each run's tokens and estimated cost are in `ai_runs`; the day's
  spend is capped by `AI_WRITER_DAILY_USD`.
- **Automations** (`src/app/seo/automations`, in the SEO menu for Content writing or Publishing access): the AI queue,
  with Content writing and Publishing as the tab's other two pages (`src/components/AutomationTabs.tsx`). The queue lists
  every keyword handed to the AI (Ready to write; the Claude API writer or an agent through the connector): AI status
  (queued, writing, written in the last 30 days, flagged, failed), when it was sent and by whom, how long it waited and
  took, runs and cost from `ai_runs`, the error, and Retry / Write anyway / Take back (Content calendar: Sign off,
  `src/actions/aiWriter.ts`); no writer status or spend line. Above it, **Run Claude now** (Content calendar: Sign off; `src/actions/routine.ts`, `src/lib/routine.ts`,
  `docs/claude-routine.md`) fires the agency's Claude Code routine through its API trigger to write from the queue with the
  connector on our Claude plan: one client or all, up to 20 keywords; the routine id and token only in `.env`
  (`CLAUDE_ROUTINE_ID`, `CLAUDE_ROUTINE_TOKEN`); each press logged in `routine_runs` (migration 0029) with the session link
  or error; at most once a minute and 25 an hour. Below it, publishing counts; publishing isn't done by the AI yet.
- Content writing (`src/app/seo/writing`, `src/views/Writing.tsx`, page access `writing`): the month's SEO keywords that
  are Ready to write (while `AI_WRITER=on` only the ones the API writer couldn't write; keywords are reviewed on the Plan
  page, typed over in their row (`saveKeyword`, before writing starts) and moved back to planning in one go
  (`backToReview`)), drafts at Writing still to send to QA1 with what they're missing, and Fixes needed (any month, with
  who sent it back), each
  with the one prompt the team pastes into Claude (`/ai-content-creation`, which writes the full piece; the skill
  lives in `.claude/skills`). The prompt is built when the page loads by `writingPrompt` (`src/lib/writingPrompt.ts`, plain
  module), which the connector's `get_deliverable` also uses for `writing_prompt` (`list_queue` only says `has_writing_prompt`). Claude saves the article on the deliverable through the connector
  (`save_draft`), which moves it to Writing, picks library photos by their tags and sends it to QA1. One with no matching
  photo stays at Writing (listed under "Drafts to send to QA1") for the writer to add one and send it on.
  Search intent is `content_items.intent` (migration 0022), blogs only: chosen with the client when the keywords are
  planned (the intent in the add row or the blog's row, or `add_deliverables`), shown read-only on the writing page and
  in the blog prompt (other types' prompts have no intent line); the blog's edit form can still correct it.
- `src/lib/perm.ts` (`requirePage`, `requireAccess`, `can`, `requireAgency`, `requireSuperAdmin`, `requireClientAccess`), `src/lib/portal.ts` (what a client may see).
- The Claude and Grok connector (`docs/connector.md`): a remote MCP server at `/mcp` (`src/app/mcp`) with its own OAuth
  sign-in. `src/lib/oauth.ts`: app registration, the Allow page's checks (`src/app/oauth/authorize`), codes and tokens
  (tables `oauth_clients`, `oauth_codes`, `app_connections`, migration 0017; only sha256 hashes stored) and `callerOf`,
  which turns a token into the person (`meById` in `perm.ts`). `src/lib/connector.ts`: the tools. What a bot saves is
  logged with `item_events.via` = the app and `status_log.via` = `app:Claude`, shown as "Name, using Claude". People
  disconnect on Your account; super admins on the person's Users page.
  `get_client_strategy` reads a client's strategy (Strategy: View) through `teamStrategy` in `src/lib/docflow.ts`, the same
  function the Strategy tab uses.
  The writing queue (keywords Ready to write, `status = 'ready'`, not being written by the API writer) is open to the
  connector too: `list_queue` lists it across clients, `flag_keyword` hands one back to Planned with a reason, and
  `save_draft` takes a saved one out of it (to Writing), so an agent on someone's Claude plan can work through it instead of the paid API writer.
- `src/lib/access.ts`: page access. The pages, levels (none, view, edit, sign off, edit + sign off), presets, and
  `itemRights` (what someone may do to one deliverable). Plain module (no server-only), also used by scripts and the seed.
  Super admins set it in **Agency Hub → Users → Page access** (`users.page_access`).
- `docs/SEO-SOP-SPEC.md`: how the SEO team works and the staged plan; its section 7 records the decisions so far.

## Rules that must not break
- **Every server action checks permissions first** (`requireAccess(page)` or `itemRights` for team members, `requireSuperAdmin`,
  portal membership). Pages are not the security boundary; actions are.
- **Every page checks page access itself** (`requirePage(page)` in the page or its view), because layouts don't re-run on
  navigation. Menus and buttons show only what the person can use. Status changes check `itemRights` in `src/lib/workflow.ts`;
  signing off needs QA: Sign off *and* being one of the step's people (the step's owner on Workflows; for marketing, the
  marketing reviewer tick on the person's page). Writers can't pass their own work at a step set to "anyone except the writer".
- **QA order:** SEO = the deliverable's workflow: writer → QA1 → QA2 → Final QA → client → published (Content refresh has no
  client step). QA1 and QA2 have checklists with every box ticked; sending back needs a note and returns it to the writer.
  Who does each check is the step's setting (now: QA1 anyone with QA sign-off except the writer, QA2 Mark, Final QA Jaden).
  Marketing = writer → Diego (marketing reviewer, checklist) → client, no workflow yet. Clients with approval turned off skip
  the client step. Status changes go through `src/lib/workflow.ts` and are logged in `status_log` (undo within 10 minutes;
  the nightly publish-on-date job and the one-time tidy also log there, with via `nightly` / `tidy` and no person).
  Strategy = writer → QA1 (Mercy) → QA2 (Mark) → Final QA (Jaden) → client → locked; its sections change only while it's
  with the writer, and "Start a new version" reopens a locked one (the client sees the approved version until then).
  Monthly report = writer → QA1 (Darcy) → QA2 (Mark) → Final QA (Jaden) → in the portal; someone emails the client the link
  and marks it sent. Both move only through `src/lib/docflow.ts` and are logged in `workflow_log` (no undo).
- **The History is team only:** `item_events`, `status_log`, `qa_reviews`, `workflow_log` and internal notes are never shown in the portal.
- **Only super admins change workflows** (who does each QA step, the checklists): `requireSuperAdmin`, logged in `audit_log`.
- **Clients only see work past internal QA** (`VISIBLE` in `src/lib/portal.ts`; for strategies the version waiting for their approval or the last approved one, `clientStrategy`; monthly reports once through Final QA), never `internal` comments, team-only strategy sections, spam leads, lead notes or AI notes (`ai_reviews`). Viewers can't approve; approvers can.
- While a client's onboarding steps are open, their portal shows only the onboarding page. Onboarding and questionnaire answers must never contain passwords (refused in `answerStep` and `saveQuestionnaire`).
- Secrets live only in `.env` on the server. Never commit `.env`, API keys, tokens or real client data. Data exports
  (`migration-data/`, gitignored) hold client data, password hashes and lead keys: never commit or share them.
- **The Agency Hub is super admins only** (`src/app/agency`: clients, client settings, members, connections, onboarding,
  the questionnaire, analytics, workflows, Claude skills, users). Every page calls `requireAgencyHub()` (or
  `requireSuperAdminPage()`) itself, the actions behind them `requireSuperAdmin()`, the team side of `saveQuestionnaire`
  too, and `hubLinks` never sends anyone else there. Links into it from the SEO and Marketing hubs and the portal show
  only for super admins. The Clients, Analytics and Client onboarding page-access rows still gate the SEO hub's own pages.
- **Test clients** (`clients.private_to`, migration 0030): a client ticked "Test client: only I can see it" (Agency Hub, new
  client or Settings) is seen only by that person: every list, queue, dashboard, client page and deliverable page, the
  portal switcher and the connector leave it out for everyone else (`src/lib/hidden.ts`: `hiddenIds`, `notHidden`,
  `seesClient`; `seoClients`, `seoClient`, `queue`, `clientOverview`, `docsAt` and `requireClientAccess` do it for most
  pages). A new cross-client list must use them too. A test client skips onboarding and the pipeline.
- **Paused and lost clients** (`clients.state`, migration 0030; `active` stays false for both, so every list keeps
  reading it): off the main pages and the nightly pull, and nothing is written for them: the API writer only claims
  keywords of active clients (they wait in the queue), Run Claude now refuses them, `list_queue` leaves them out and
  `save_draft` refuses them. Their pages still open, listed under **Paused and lost clients** on the Agency Hub and the
  SEO Dashboard (Deliverables). Lost also moves the pipeline deal to Lost. Set in the client's Settings, logged in `audit_log`.
- **Only super admins see and change tasks** (the task board, task pages, and the task panel on client
  pages): pages use `requireSuperAdminPage`, task actions `requireSuperAdmin`.
- **"View as" is super admins only and view-only** (`src/lib/viewAs.ts`, switch in `src/components/ViewAs.tsx`): `getMe`
  returns the viewed person so pages show exactly what they'd see, refuses every server action while it's on, and the
  connector's sign-in refuses it too. The cookie is signed, tied to the super admin who set it, and lasts 2 hours.
  Switching on and off is logged in `audit_log`. Never let an action run as the viewed person.
- **Only super admins manage people** (create, edit, deactivate, delete, passwords, roles, page access: `requireSuperAdmin`), and there
  must always be one active super admin left.
- Passwords exist only as scrypt hashes in `users.password_hash`. Never put a password in a URL, flash message, log,
  audit entry or Sentry event.
- Files are only served through the hub's routes after a permission check (clients: their own client's visible work).
  Caddy never serves `UPLOADS_DIR`, and S3 buckets stay private.
- Articles are saved only through `sanitizeDoc` + `storedArticle` (`src/lib/article.ts`); editor JSON is never trusted.
  `content` (Markdown) is what the Sheets and Docs imports write; `content_json` is used only while its `md` fingerprint
  matches `content`, so an import's change always shows.
- Sentry never receives request bodies, cookies or secrets in addresses (`src/lib/sentryOptions.ts`,
  `maxRequestBodySize: 'none'`).
- Lead intake (`/api/leads?c=<slug>&k=<key>`) checks the client's secret key with a constant-time compare and flags spam rather than dropping it.
- CSV downloads guard against spreadsheet formulas (cells starting with `= + - @`).
- **The connector never does more than the person could in the hub.** Every `/mcp` request goes through `callerOf`
  (token valid, login active, same `session_version`, Claude and Grok connector access), and every tool checks page
  access and `itemRights` like the hub's own actions. Bots can't pass QA, approve or publish to websites. Bots can add photos to a
  client's library only from links the person gives, saved as the hub's own copy (`add_client_images`, `src/lib/remoteImage.ts`:
  https only, private addresses blocked at connect time and on every redirect, size and time limits, type from the bytes); they
  list, rename, tag and delete library photos with the Images tab's rules (Image library or Marketing Hub: View to read, Edit to
  change; deleting is marked destructive and needs the person's yes). A finished
  first draft (`save_draft`: article, H1, meta title, meta description, slug; GBP: post copy) gets photos from the
  client's own library chosen by their tags (`src/lib/imageMatch.ts`, never images from outside the library, only when it has none) and
  is sent to QA1 through `submitItem` as the person (`status_log.via` = `app:Claude`), with the same AI check as the
  hub's Send button; with no matching photo it stays at Writing instead. Work QA or the client sent back is never
  sent on by a bot. Drafts change only while the deliverable is with the writer (`SUBMIT_FROM`); status moves still go
  through `moveItem` / `submitItem`. Articles from bots go through `sanitizeDoc` + `storedArticle`. Codes, tokens and app secrets are
  stored only as hashes and never logged.
- **The Claude API writer only writes what the team approved, as the person who approved it.** Approving needs Content
  calendar: Sign off (`requireAccess('calendar', 'signoff')`) and Edit on that kind of deliverable; the writer checks
  both again before it saves. It only writes Ready to write SEO deliverables (not GBP posts) with no article, saves
  only if nobody wrote it meanwhile, never touches work sent back by QA or the client, and stops (flagged) on
  cannibalization unless the team chose "Write anyway". It runs only where `AI_WRITER=on` and stops for the day at
  `AI_WRITER_DAILY_USD`. The API key (and workspace id) live only in `.env`; only super admins change the skills (Agency Hub → Claude skills, logged in `audit_log`).

## Style
- Plain, short UI text in Canadian English. Times in America/Toronto.
- After a change, redirect with `?ok=` / `?err=` (use `withFlash` from `src/lib/flash.ts`); the Toast shows it.
- Reuse the shared components (`src/components`) and CSS classes in `src/app/globals.css` (`panel`, `stat`, `pill`, `btn`, `table`, `chips`, `seg`).
- Brand: black header with the orange gradient line, charcoal pages (`#111`, panels `#232323`), the orange gradient
  (`--grad`, `bg-grad`) for primary buttons, the chosen chip, tab or switch and progress bars, Bebas Neue headings, DM
  Sans text. Labels are in plain sentence case; only the small orange line above a title (`crumbs`, `PageHead`'s `label`)
  is in capitals.

## Decisions so far
- **Sign-in (Phase 1):** username and password only. No email verification, codes or automated password recovery: a
  super admin resets passwords. New passwords are changed at first sign-in (on by default).
- **Roles:** `super_admin` (every page, plus people, passwords, roles, page access and workflows) and `team` (the pages their page
  access allows). The `admin` role was removed in migration 0014 (admins became team with All clients: Edit). Client
  logins have no agency role.
- **Page access (stage 1 of `docs/SEO-SOP-SPEC.md`):** per person, per page, managed by super admins only. Pages not
  built yet get their rows when they're built; the Marketing Hub has one on/off row for now.
- **Workflows (stage 2):** stored as data and seeded with Content creation, Content refresh and GBP posts. A step's people
  and checklists are settings changed in place; changing the steps themselves will make a new version (the builder,
  stage 5), and deliverables stay on the version they started on. Marketing stays as it was for now.
- **Strategy and monthly report QA (stage 3):** workflows 4 (Strategy) and 5 (Monthly report) with their own checklists
  (kinds `strategy` and `report` in `qa_checklists`). Strategies that existed before count as approved (version 1), so
  portals kept showing them. Onboarding itself has no QA: the strategy written from it does. New page: Monthly reports.
- **Monthly SEO report (18 Dec 2026):** modelled on the Legacy Garage Doors report, cleaner. The nightly pull saves each
  month's numbers (`seo_monthly`): Search Console (totals, search terms by position, top terms and pages), GA4 (channels,
  devices, landing pages, key events, visits from AI assistants) and Business Profile (views on phones and computers,
  search terms). Each month is compared with the one before. Mark writes the overview, a note under each section and the
  next steps. AIclicks isn't used (its columns went in migration 0019), and Search Atlas's own scores are left out;
  rankings and backlinks will come from DataForSEO.
- **Claude and Grok connector:** the team's bots stay in Claude's and Grok's own apps and save into the hub through a
  connector instead of the Google Sheet. (Since 22 Dec 2026 approved keywords are also written through the Claude API,
  paid per use; see the next point. The connector stays for writing by hand.) Each person connects their own app and
  signs in on the hub's page; the bot works as them. Access is a page-access row, off except for super admins (View: read,
  Edit: save, within their other page access). SEO deliverables only. Bots write ordinary Markdown (`##` sections); the
  connector shifts headings to the hub's (`#` = H2), leaves out outside images, and takes a top `#` title off as the H1
  (only filling an empty H1; bots send `h1` to change one).
- **Claude API writer (22 Dec 2026):** keyword/topic planning, then the team approves each keyword (Content calendar:
  Sign off, ticked on the client's type tabs); the hub writes it with the Claude API using the agency's own two
  skills (uploaded as custom Agent Skills) soon after approval, one at a time at full price (no batch discount), and sends
  it to QA1. The Content writing page stays as the fallback for flagged, failed or by-hand keywords. Model
  claude-opus-5-5 at effort high, server-side refusal fallbacks on, a daily spending cap.
- **Files:** S3-ready. The same keys on disk and in S3; `STORAGE_DRIVER=s3` switches; `pnpm storage:to-s3` copies.
- **Articles:** written in the Tiptap editor and stored as Tiptap JSON (`content_json`) plus Markdown made from it
  (`content`), so the imports and the AI check keep working; one renderer everywhere. The page's headline is its own
  field, `content_items.h1` (migration 0018), drawn above the article, never inside it: stored Markdown starts at the
  sections, with the hub's headings one `#` shorter than ordinary Markdown (`#` = H2). The Docs import and the
  connector convert at the edge with `takeTitle`, `headingsIn` and `headingsOut` (`src/lib/article.ts`); `title` stays
  the working title the Sheets sync matches on. Articles imported before 0018 are still in the old layout (see Still to do).
- The agency's existing data lives in **Google Sheets**, not a database. Bringing it in = import screens (leads already have one on each client's Leads tab; clients and content plans still need one).
- **Data sources for the nightly jobs (not built yet):** free official APIs first (Search Console, GA4, Google Ads, Meta, Google Business Profile, Search Atlas for backlinks), **DataForSEO as the fallback** when a source isn't connected, fails or has no data (SERP ranks, keyword volume, LLM mentions, reviews, backlinks, traffic estimates). Store the source on every number, label estimates, never mix estimates into real totals, and cap DataForSEO spend per day.

## Still to do
0. Older article text (paused 18 Dec 2026): the ~920 articles imported before the H1 field still have the doc's title as a
   `#` heading and every heading a level too small. `pnpm docs:fix-headings` converts them, but before it's run with
   `--write` it must also shift the 11 title-less articles and skip articles already in the new layout (now it would
   shift those twice on a second run). Then `pnpm docs:import --from=2025-02 --to=2026-10 --undated --write` brings in
   the older text (preview: 2,825 Docs read, 2,824 deliverables would change; one test Doc can't be opened). Both run
   locally before the data moves to the server.
1. Import screens for clients and content plans from the Google Sheets.
2. Nightly jobs: Search Console, GA4, Google Business Profile, Google Ads and Meta are done (`src/jobs`; Business Profile waits
   on Google approving API access). Still to add: TikTok, and the DataForSEO fallback (a `source` column on stored numbers, tables for keyword rankings, keyword stats and API usage/spend; ranks on deliverable pages, Analytics and the monthly report, search volume on the Plan page, the report's backlinks).
3. Meta and Google lead-form webhooks (website forms already work).
4. Claude API writer: upload the two skills, set `AI_WRITER=on` and the skill ids on the server, give approvers Content
   calendar: Sign off (`docs/ai-writer.md`). Watch the first runs' cost in `ai_runs` and tune `AI_WRITER_EFFORT`.
5. Publishing to WordPress isn't planned in the hub: someone is building a separate publishing tool (18 Dec 2026).
   The Claude and Grok connector is built (`docs/connector.md`): turn it on per person in Page access, check Grok's
   sign-in on the public address (its return address isn't documented: `CONNECTOR_REDIRECT_HOSTS`), then turn the Sheets
   import off (`SHEETS_SYNC`) once every bot saves through it.
6. Connect production when the details arrive: the database (`docs/data-migration.md`), the S3 bucket and keys (then
   `pnpm storage:to-s3`), and the Sentry DSN. Until files move to S3, back up `UPLOADS_DIR` with the database.
7. The rest of the SEO SOP (`docs/SEO-SOP-SPEC.md`, section 7): integrations (stage 4), the workflow builder (stage 5).
   Still to decide: who does QA1 on deliverables by default.
