# SEO Hub: SOP spec for the rebuild

> **Read section 7 first:** it records what was decided after this file was written. The Hub is Next.js + PostgreSQL on a VPS (see `README.md`), not Supabase + Netlify as step 1 below says.

Source: the "SEO Hub: QA-first workflow" whiteboard (pages "In the SEO Hub" and "Hub pages and access"), exported 17 Dec 2026.

This file describes **how the Whissel SEO team works** and **what the SEO Hub must do to support it**. Use it as the source of truth when planning changes to the Hub. Where something is marked *Planned*, *Unsure* or *Open*, it is not decided yet: ask before building it.

## How to use this file (for Claude in VS Code)

1. Read this whole file, then read the current Hub codebase (Supabase + Netlify app).
2. Compare the two and write a plan: what already exists, what needs changing, what is new. Group it into small stages.
3. Suggested order: (1) per-person logins and page access, (2) QA stages in the QA queue, (3) workflow changes per row, (4) new integrations (DataForSEO, Google Business Profile API, bot reporting), (5) the workflow builder in section 6. Build stages 2–3 so the workflows are stored as data from the start, not hard-coded; that makes stage 5 an editor on top rather than a rewrite.
4. Do not change code until the plan is approved.

---

## 1. People and roles

| Person | Role | Notes |
|---|---|---|
| Jaden | Client meetings, onboarding, **Final QA on everything** | Runs the monthly client call. Top of the hierarchy. |
| Mark | Team operations, **QA2 sign-off** | Builds strategies and monthly reports. Reports to Jaden. |
| Darcy | Client communication | Sends reports, relays client comments. Reports to both Jaden and Mark. QA1 on monthly reports. |
| Bailey | Sales | Same edit access as Jaden and Mark across team pages. |
| Mercy | Team: content + keywords | Keyword research and clustering; QA1 on strategy, keyword map and GBP posts. |
| MJ | Team: content QA, images, technical, GBP | QA1 on content and refreshes; image library; technical audit owner; GBP. |
| Carlo | Team: devs / publishing | Runs the publishing bots; implements technical fixes by hand. |
| Neil | Team: devs / publishing | Same as Carlo. Separate login. |
| Client | External | Portal access only: approvals, strategy, analytics, recently live work. |

### Bots

| Bot | Job | Status |
|---|---|---|
| Claude (writer access) / Connie | Writes briefs, drafts, refreshes and GBP posts; saves to the Hub and sends to QA | Live |
| AI notes (QA0) | Automated pre-check before any human review | Live for content; needs extending to strategy, keyword map, GBP posts and reports |
| Publishing bots | Publish only approved items, save the live URL | Run by Carlo + Neil |
| Vera | Checks published posts are live + indexable (QA3) | Planned to report into the Hub |
| Tina | Monthly technical audit (Search Console + Screaming Frog) | Planned to report into the Hub |
| Peter | Weekly page-speed checks (mobile + desktop) | Planned to report into the Hub |
| Cindy | Monthly name / address / phone check for GBP | Planned to report into the Hub |

### Tools

- **Search Atlas is being removed.** The Hub replaces it.
- **DataForSEO** replaces Search Atlas for keyword data and backlink data. (Open: whether it also replaces Semrush.)
- **Google Business Profile API** for GBP audits and post scheduling.
- **Google Search Console + GA4** synced into the Hub per client.
- **ClickUp** stays for technical fix tasks and monthly recommendations. Tasks are not moved into the Hub.
- **Figma is replaced** by the Hub's image library.
- **OTTO is gone.** Technical fixes are done by hand in the CMS.
- AI Clicks is still pulled separately for reports.

---

## 2. QA model

Every row passes the same gates, left to right. Nothing ships until it passes the gates in its row.

| Gate | Who | What it is |
|---|---|---|
| QA0 | AI (bot) | Automated pre-check. On fail, goes straight back to the produce step ("Fail → fix"). |
| QA1 | Peer (not the author, where possible) | Peer review with a checklist. A checklist item can't be skipped. |
| QA2 | Mark | Sign-off. Sending back requires a note. |
| Final QA | Jaden | Last internal approval before the client sees it. |
| Client approval | Client in the portal | Approve, or request changes with a note. |
| QA3 | Bot / person | Verify once live (page loads, links work, indexable). |

**Fail loops**

- AI fail (QA0) → back to that row's produce step.
- Human fail (QA1 / QA2 / Final QA) → back to the produce step, so the rework passes QA0 again.
- QA3 fail on content → back to publishing.
- Client "request changes" → back to the writer, then back to the client.

**Hub requirement:** the QA queue currently has a single "Pass" step. It must record QA0, QA1, QA2 and Final QA as **separate stages**, each with who signed off and when, so every sign-off is on record.

---

## 3. Workflows

Each workflow is a row. Steps are in order. "Hub" = runs in the SEO Hub; "Outside" = outside the Hub; "Planned" = to be built.

### 3.1 Onboarding (once per client)

1. **Client via Darcy**: onboarding questionnaire. *(Outside)*
2. **Mark + Jaden**: add the client, contacts and monthly targets in the Hub. *(Hub)*
3. **Mark + Claude**: build the strategy (seo-client-onboarding skill) in the Strategy tab. *(Hub)*
4. **QA0 · AI notes**: flags missing sections, gaps and facts to check. Fail → back to step 3.
5. **QA1 · Mercy**: peer review of competitors, keywords and content plan.
6. **QA2 · Mark**: signs off the strategy.
7. **Final QA · Jaden**: approves before the client sees it. Fail → back to step 3.
8. **Client approval (portal)**: approves strategy; their notes land on the Strategy tab.
9. **Strategy tab**: approved strategy locked → feeds Keyword planning (step 3.2, research).

### 3.2 Keyword planning (monthly)

1. **Jaden · monthly call**: same call as the monthly report review. The client approves next month's keywords in the meeting (no portal approval for keywords).
2. **Mercy + Connie**: keyword research + clustering in the Hub from DataForSEO data. *(Planned)*
3. **QA0 · map check**: flags duplicate and cannibalised keywords. Fail → back to step 2. *(Planned)*
4. **QA1 · Mercy**: checks the clusters and keyword map.
5. **QA2 · Mark**: signs off the month's keyword map.
6. **Final QA · Jaden**: approves the month's keyword map.
7. **Plan a month**: approved topics fill the content calendar. Replaces the Progress Sheet. → feeds Content creation step 1.

### 3.3 Content creation (blogs, money pages, location + experience pages)

1. **Content calendar**: planned topic is ready this month. *(Hub)*
2. **Claude (writer access)**: checks the calendar, writes, saves the draft, sends it to QA. *(Hub)*
3. **MJ · Image library**: adds images to the Hub's library and sets the featured image. *(Hub)*
4. **QA0 · AI notes**: issues flagged before anyone reviews. Fail → back to step 2.
5. **QA1 · MJ**: QA checklist; can't pass with a box unticked.
6. **QA2 · Mark**: sign-off; sending back needs a note.
7. **Final QA · Jaden**: page + Google preview before the client sees it. Fail → back to step 2.
8. **Client approval (portal)**: approve, or request changes with a note. Changes → back to step 2, then back to the client.
9. **Publishing bots (Carlo + Neil)**: publish only approved items, save the live URL.
10. **QA3 · bot (Vera)**: indexing recorded on the item; Mark spot-checks. Fail → back to step 9.
11. **Recently live**: client sees it in their portal; History shows every step. → live pages feed Content refresh.

### 3.4 Content refresh

1. **Analytics tab**: synced GSC data shows pages losing clicks, for prioritising. *(Planned)* Also fed by "Recently live" pages from 3.3.
2. **Claude (writer access)**: refresh saved as a draft and sent to QA.
3. **QA0 · AI notes**: same pre-check as new pages. Fail → back to step 2.
4. **QA1 · MJ**: compare with the live version.
5. **QA2 · Mark**: sign-off.
6. **Final QA · Jaden**: approves before publishing. Fail → back to step 2.
7. **Publishing bots (Carlo + Neil)**: update the live page.
8. **QA3 · bot**: indexing recorded on the item.
9. **History**: refresh logged against the original page.

### 3.5 Technical SEO

1. **Tina + Peter bots**: monthly audit and weekly speed checks report into the Hub. *(Planned)*
2. **MJ · ClickUp**: each fix becomes a ClickUp task with an owner and due date. *(Outside)*
3. **QA2 · Mark**: approves each fix. *(Unsure if needed)*
4. **Final QA · Jaden**: approves the fix list before devs start. *(Unsure if needed)*
5. **Carlo + Neil**: implement each approved fix by hand in the CMS (no OTTO). *(Outside)*
6. **QA3 · MJ + Vera bot**: re-audit results report into the Hub. Fail → back to step 5. *(Planned)*
7. **MJ · ClickUp**: task closed in ClickUp. *(Outside)*

### 3.6 GMB / local

1. **Hub GBP audit**: content plan from current blogs; profile data from the Google Business Profile API. *(Planned)*
2. **Claude (writer access)**: GBP posts drafted into the Hub, sent to QA.
3. **MJ · Image library**: picks each post's image from the Hub's library.
4. **QA0 · AI notes**: posts pre-checked. Fail → back to step 2.
5. **QA1 · Mercy**: checks posts against the GBP preview.
6. **QA2 · Mark**: final QA on posts.
7. **Final QA · Jaden**: approves before client review. Fail → back to step 2.
8. **Client approval (portal)**: optional.
9. **Google API**: approved posts scheduled to the Business Profile from the Hub. *(Planned)*
10. **QA3 · Cindy bot**: monthly name, address, phone check logged in the Hub. *(Planned)*

### 3.7 Off-page

1. **Hub backlink audit**: backlink data pulled from the DataForSEO API. *(Planned)*
2. **Team · Hub**: outreach for backlinks.
3. **Team · Hub**: classified backlinks stored on the client. Then it splits:
   - **Paid backlinks** → QA2 · Mark approves disavow + paid spend → Final QA · Jaden approves → step 4.
   - **Free backlinks** → straight to step 4.
4. **Team**: acquire links, paid listings, disavow. *(Outside)*
5. **QA3 · Team**: new links live + indexed. *(Outside)*
6. **Team**: monthly backlink report (backlink-audit-html). *(Outside)*

No QA0 or QA1 on this row (by decision).

### 3.8 Monthly reporting

1. **Analytics connections**: GSC + GA sync per client; AI Clicks still pulled separately. *(Hub)*
2. **Mark · client overview**: this month's numbers already in the Hub; Mark adds commentary. *(Hub)*
3. **QA0 · AI notes**: every figure and claim checked against the synced GSC/GA data; right client, right month. Fail → back to step 2.
4. **QA1 · Darcy**: read-through.
5. **QA2 · Mark**: reviews the report after Darcy.
6. **Final QA · Jaden**: approves before Darcy sends it. Fail → back to step 2.
7. **Client portal**: client sees the numbers; Darcy sends the report link by email.
8. **MJ · ClickUp**: monthly recommendations. *(Outside)*

The monthly report is reviewed with the client on **Jaden's monthly call**, which is the same call that starts Keyword planning (3.2 step 1).

### 3.9 Links between workflows

- Onboarding (3.1, Strategy tab) → Keyword planning research (3.2 step 2).
- Keyword planning (3.2, Plan a month) → Content calendar (3.3 step 1).
- Content creation (3.3, Recently live) → Content refresh (3.4 step 2).
- Monthly reporting call = Keyword planning call (both run by Jaden).

---

## 4. Hub pages and access

Everyone has their own login and only sees pages where they have access. Levels: **Edit**, **Sign off** (QA gate), **Edit + sign off**, **Approve** (client), **View**, blank = no access.

Pages marked 🔴 need building or major changes.

| Hub page | What it's for | Bailey | Jaden | Mark | Darcy | Mercy | MJ | Carlo | Neil | Client | Bots |
|---|---|---|---|---|---|---|---|---|---|---|---|
| All clients | Dashboard of every client: this month's progress + alerts | Edit | Edit | Edit | View | View | View | View | View | | |
| Client onboarding | Questionnaire, client setup, contacts, monthly targets | Edit | Edit | Edit | View | | | | | Edit | |
| Strategy | The client's strategy; client notes land here | Edit | Edit | Edit | View | View | View | | | View | |
| 🔴 Keyword plan (monthly) | Research + map for next month; QA0 map check | Edit | Edit + sign off | Edit + sign off | View | Edit | View | | | | Map check · DataForSEO |
| Content calendar | Planned topics by month across all content types | Edit | Edit | Edit | View | Edit | Edit | View | View | View | Claude reads |
| Content editor | Blogs, location + experience pages, refreshes | Edit | Edit | Edit | | Edit | Edit | | | | Claude writes |
| 🔴 GBP posts | Drafts, images and schedule for Google Business posts | Edit | Edit | Edit | | Edit | Edit | | | | Claude writes · Google API posts |
| Image library | Client images, tags, featured images (replaces Figma) | Edit | Edit | Edit | | View | Edit | View | View | Edit | |
| 🔴 QA | QA0 to Final QA stages; checklist, notes, history | Edit | Edit + sign off | Edit + sign off | Sign off | Sign off | Sign off | | | | AI notes |
| Client approvals | What's waiting on the client; requests for changes | View | View | View | Edit | | | | | Approve | |
| Publishing | Approved items ready to go live; live URLs | Edit | Edit | Edit | | | View | Edit | Edit | | Bots run by Carlo + Neil |
| 🔴 Live checks (QA3) | Indexing + live-page checks after publishing | Edit | Edit | Edit + sign off | | View | Edit | Edit | Edit | | Vera, indexing |
| 🔴 Technical audit | Audit results + fix list (tasks stay in ClickUp) | Edit | Edit | Edit + sign off | | | Edit | View | View | | Tina, Peter |
| 🔴 GBP audit | Profile audit from Google's API; name, address, phone checks | Edit | Edit | Edit | | | Edit | | | | Cindy |
| 🔴 Backlinks | DataForSEO backlink data, disavow list, paid spend | Edit | Edit + sign off | Edit + sign off | | View | View | Edit | Edit | | |
| Analytics | GSC + GA numbers, pages losing clicks | Edit | Edit | Edit | View | View | View | | | View | Sync |
| Monthly reports | Report build and its QA; sent to the client | View | Sign off | Edit | Sign off | | | | | View | Figures check |
| 🔴 People + access | Logins and which pages each person can open | Edit | Edit | View | | | | | | | |

---

## 5. Build list

### Must build or change

1. **Per-person logins and page access** (People + access). Today the Hub has admin / staff / client roles only; this needs per-person, per-page levels from section 4.
2. **QA stages** in the QA queue: separate QA0, QA1, QA2 and Final QA, each recorded with who and when; fail routing as in section 2.
3. **QA0 AI notes beyond content**: run on strategy docs, keyword maps, GBP posts and monthly reports (figures checked against synced GSC/GA data).
4. **Keyword plan page** with DataForSEO keyword data and a duplicate / cannibalisation map check.
5. **Backlinks page** with DataForSEO backlink data, outreach, classification (paid vs free), disavow list and paid spend.
6. **GBP audit + GBP post scheduling** through the Google Business Profile API.
7. **Bot reporting into the Hub**: Vera (live checks), Tina (technical audit), Peter (page speed), Cindy (NAP checks).
8. **Live checks (QA3) page**: indexing and live-page results per item; QA3 fail goes back to publishing.
9. **Client portal analytics**: clients should see their analytics.
10. **Publishing**: confirm the publishing page fits bots run by Carlo + Neil (it was built around the Grok bots).

11. **Workflow builder** (see section 6): an editable flowchart in the Hub that drives the real routing.

### Stays outside the Hub

- ClickUp: technical fix tasks and monthly recommendations.
- Link acquisition, paid listings and disavow submission.
- Onboarding questionnaire (Darcy).
- AI Clicks data for reports.

### Open questions (ask before building)

- Technical SEO: are QA2 (Mark) and Final QA (Jaden) needed on the fix list?
- Does DataForSEO replace Semrush as well as Search Atlas? Suggested test: run one client's backlink audit through both and compare.
- Keyword planning: Mercy both researches and does QA1 on the keyword map. Should someone else (e.g. MJ) do QA1?
- Onboarding: Mark builds the strategy and also signs QA2. Is that intended?
- An "Editing history" note was added to the access page. Is this a new page or feature? Confirm what it should do.

---

## 6. Workflow builder (editable flowchart that drives the real flow)

A page in the Hub that shows the workflows in section 3 as a chart, like the whiteboard: one row per workflow, columns for Trigger → Produce → QA0 → QA1 → QA2 → Final QA → Client approval → Ship → QA3 → Close, with coloured boxes and fail lines. The difference from the whiteboard: **editing the chart changes how work actually moves through the Hub.** The chart is the configuration, not a picture of it.

### What it must do

- **Show** every workflow as a chart, using the same colours as the board: green = runs in the Hub, grey = outside, orange = human QA gate, blue = AI check, purple = client approval, outline = planned.
- **Edit** steps: add, remove, reorder, rename; change the owner (person or role); change the step type (produce, AI check, human QA gate, client approval, ship, live check, close, outside-the-Hub step).
- **Edit routing**: where a pass goes, where a fail goes (back to which step), whether client approval is required, optional or skipped, and links between workflows (e.g. Plan a month → Content calendar).
- **Drive the Hub**: the QA queue, notifications, "who does this next", and the stage shown on each item all read from the saved workflow. If Jaden adds a QA1 step to GMB, new GMB posts start stopping at that step.

### Data model (suggested)

- `workflows`: id, name (e.g. "Content creation"), cadence (once per client / monthly / ongoing), version, status (draft / live).
- `workflow_steps`: id, workflow_id, position, column (trigger, produce, qa0, qa1, qa2, final_qa, client_approval, ship, qa3, close), label, description, step_type, owner (person or role), runs_in (hub / outside / planned), checklist (for human gates).
- `workflow_transitions`: from_step, to_step, kind (pass / fail / client_changes / feeds_workflow), label (e.g. "Fail → fix").
- Each content item, report, strategy etc. stores `workflow_id`, `workflow_version` and `current_step_id`; every move writes a row to a history table (who, when, pass/fail, note).

### Rules and safeguards

- **Who can edit:** Jaden and Mark (and Bailey, matching their access elsewhere). Everyone else can view the chart for the workflows they work in.
- **Draft then publish:** edits are made in a draft version, shown side by side with the live one, and only take effect when published. Keep every published version so changes can be rolled back.
- **Items already in progress** finish on the version they started on; new items use the new version. (Or offer an explicit "move in-progress items" action with a preview.)
- **Validation before publish:** every workflow that reaches a client must have a Final QA step; every fail line must point to an earlier step; every step must have an owner; no step can be unreachable.
- **Audit log:** record who changed which workflow, when, and what changed.
- Seed the builder with the eight workflows in section 3 so it starts matching today's process.

### Suggested build approach

Build the data model and routing engine first (as part of the QA stages work), with the eight workflows loaded as seed data. Add the visual editor afterwards; until then the workflows can be edited as data. For the chart itself, a node-based canvas library (for example React Flow) fits the row-and-column layout and the fail loops.

---

## 7. Status and decisions (17 Dec 2026)

Answers to the open questions and the plan review, and what is built so far. Where this section and the sections above disagree, this section wins.

### Decided

- **People + access:** managed by super admins only (not Bailey or Mark as in the section 4 table), in Agency Hub → Users → Page access.
- **QA0 (AI checker):** skipped for now. When it is built, QA0 leaves notes on the deliverable and passes it to the next QA step for revision. It never fails an item.
- **Checklists:** on both QA1 and QA2; every box must be ticked to pass.
- **Marketing side:** skipped for now. The Marketing Hub keeps working as it does today, with one on/off access row.
- **Keyword plan:** skipped. Keywords are entered by hand; a meeting view for working through them with the client on a call will come later.
- **Technical SEO:** no QA steps on the fix list; tasks stay in ClickUp.
- **Semrush vs DataForSEO comparison:** skipped.
- **Mercy researching and doing QA1 on the keyword map:** yes, as intended.
- **Mark building the strategy and signing QA2:** yes, as intended.
- **"Editing history":** a Shopify-style History at the bottom of each deliverable: created, edits (naming the fields changed), status moves, QA passes and fails with notes, client decisions, images and files, live URL, published. A team-only note box at the top; each entry shows the time ago, with the exact time on hover. It replaces today's small History box.

### Still to decide

- Who does QA1 on deliverables by default. It's a step setting now (Agency Hub → Workflows) and starts as anyone with QA: Sign off except the writer. (Strategies and monthly reports have named QA1 people: Mercy and Darcy.)

### Built: page access (stage 1)

- Every team member has a level per page: No access, View, Edit, Sign off, or Edit + sign off (QA only). Super admins can always do everything; client logins use the portal as before.
- Pages someone can't open are hidden from their menus, and every page and server action checks the level (`src/lib/access.ts`; `requirePage` and `requireAccess` in `src/lib/perm.ts`).
- Signing off at a QA step needs both QA: Sign off and being one of that step's people. (Stage 1 used ticks on each person's page; stage 2 moved the SEO steps' people to Workflows. Marketing QA is still ticked on the person's page.)
- The "Approve" level in section 4 stays with the client's portal logins (approver or viewer). The team records a client's answer given by email or phone with Client approvals: Edit.
- Pages not built yet (live checks, technical audit, GBP audit, backlinks) get their access rows when they are built; Monthly reports got its row in stage 3. Sales pipeline and Marketing Hub rows were added; they are not in the SOP.
- The old admin role is gone: admins became team members with All clients: Edit.
- Starting points (presets) on the new-person form and the access grid, taken from the section 4 table:

| Preset | For | Differences from the section 4 table |
|---|---|---|
| Management | Jaden, Mark, Bailey | Bailey's QA is Edit (no sign-off), as in the table |
| Client communication | Darcy | none |
| Content and keywords | Mercy | none |
| Content QA, images and GBP | MJ | none |
| Developers and publishing | Carlo, Neil | none |
| View only | someone new | sees every SEO page, changes nothing |

### Built: workflows, separate QA steps and the History (stage 2)

- Workflows are data (`workflows`, `workflow_versions`, `workflow_steps`, `workflow_transitions`; migration 0015), seeded with Content creation (blogs and pages), Content refresh (chosen for a page that's already live; no client step) and GBP posts. Each SEO deliverable stores its workflow, version and step; a database trigger keeps the step in line with its status (`src/lib/flow.ts` reads them, `src/lib/workflow.ts` moves deliverables). Marketing deliverables aren't on a workflow: writer → Diego → client, as before.
- The steps: Planned → Writing → QA1 → QA2 → Final QA → Client (skipped for clients who don't approve SEO work) → Approved → Live. The new status `peer_qa` is QA1; `internal_qa` is QA2 and `final_qa` is Final QA, so deliverables already in QA kept their place (Mark's queue became QA2, Jaden's became Final QA).
- QA1 and QA2 have a checklist per type (QA1's started as a copy of the old one); every box must be ticked to pass. Sending back needs a note and returns the deliverable to the writer. After the client asks for changes, the revision goes straight back to the client.
- Who does each check is a step setting in **Agency Hub → Workflows** (super admins): anyone with QA: Sign off except the writer (QA1, for now), or named people (QA2: Mark and Final QA: Jaden, carried over from the old reviewer ticks). The checklists are edited on the same page. Changes to both are logged in the audit log.
- The QA queue has QA1, QA2 and Final QA tabs; Start goes through only the items the person can check, and the others show who they're for.
- The History at the bottom of each deliverable: added or imported, edits with the fields changed (the Sheets and Docs imports too), team notes, status moves, QA passes and send-backs with their notes, client decisions, images, files and the live URL. Team only: clients never see it.
- Changing a workflow's steps (adding, removing, reordering) will make a new version in the workflow builder (stage 5); deliverables stay on the version they started on.

### Built: strategy and monthly report QA (stage 3)

- Two more workflows (migration 0016): **Strategy** (Writing → QA1 → QA2 → Final QA → Client → Locked) and **Monthly report** (Writing → QA1 → QA2 → Final QA → In the portal). QA1 is Mercy for strategies and Darcy for reports; QA2 is Mark and Final QA Jaden, as for deliverables. Each has its own QA1 and QA2 checklists; every box must be ticked to pass, and sending back needs a note.
- **Strategy:** sending it to QA1 saves a copy of the sections (`strategy_rounds`); QA and the client read that copy, and the sections can be changed only while the strategy is with the writer. The client approves it in their portal or asks for changes (a note is required); the team can record an answer given by email or phone (Client approvals: Edit). After changes, the revision goes straight back to the client. Once approved it's locked; "Start a new version" reopens it as version 2, 3… and the client keeps seeing the approved version until the new one is approved. Strategies that existed before stage 3 count as approved version 1, so portals kept showing them.
- Onboarding itself has no QA step: the strategy written from it is what goes through QA.
- **Monthly report:** one per client and month (SEO Hub → Reports, and a Reports tab on each client). Starting it saves that month's numbers against the month before, from the nightly pull (`seo_monthly`): Search Console (clicks, times shown, click rate, position, search terms by position with up to 12 months of history, top search terms and pages), Google Analytics (visits, visitors, engagement, channels, devices, landing pages, key events, visits from AI assistants), Business Profile (views on phones and computers, calls, directions, website clicks, the searches it showed up for) and the SEO work that went live that month. The numbers can be updated until it goes to QA, then stay as they are. Mark writes the overview, a note under each section and the next steps, in the report itself; after Final QA it's in the client's portal (Reports), and whoever emails the client the link marks it as sent.
- Both have a team-only History (`workflow_log`) and show in the QA queue next to deliverables. New page access row: Monthly reports (View / Edit).

### Next stages (not built yet)

4. Integrations: a bot API with one token per bot, live checks (QA3; a failure goes back to publishing), a DataForSEO backlinks page (paid links signed off by Jaden and Mark), the Business Profile audit and post scheduling once Google approves API access, a technical audit page with no QA.
5. The workflow builder in section 6.
