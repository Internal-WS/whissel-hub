# Claude and Grok connector

The team's bots in Claude and Grok can work in the hub instead of the Google Sheet. Each person connects their own
Claude or Grok to the hub once, signing in on the hub's own page, and the bot then works **as that person, with their
page access**: it reads plans and deliverables and saves drafts, live URLs, indexing checks and notes. The bots keep
running in Claude's and Grok's own apps, on each person's own plan. The hub uses no AI API for this and pays nothing.

Everything a bot saves shows in the deliverable's History as **"Name, using Claude"** (or Grok). It still goes through QA:
a bot's finished first draft gets photos from the client's library (chosen by their tags) and is sent to QA1, but a bot
can't pass QA, approve or publish to a website, and work sent back by QA or the client waits for the person to send it on.

## Before anyone connects (super admin)

1. **The hub is on its public address**, over https, and `AUTH_URL` in the server's `.env` is that address exactly
   (for example `https://hub.example.com`, no slash at the end). The connector's address is `AUTH_URL` + `/mcp`.
   If `AUTH_URL` changes later, everyone has to connect again.
2. **The database is up to date:** `pnpm db:migrate` on the server (migration 0017 adds the connector's tables).
3. **Turn it on for each person** in **Agency Hub → Users → (the person) → Page access → Claude and Grok connector**.
   It's off for everyone except super admins.
   - **View:** the bot can read clients, plans and deliverables.
   - **Edit:** it can also save. It can still only save what the person could change in the hub themselves:

     | The bot wants to | The person also needs |
     |---|---|
     | Save a draft (article, meta title, meta description, slug) | Content editor: Edit (GBP posts: GBP posts: Edit) |
     | Add deliverables to a month | Content calendar: Edit, or Edit on that kind of deliverable |
     | Save a live URL, record indexing | Publishing: Edit, or Edit on that kind of deliverable |
     | Mark something published | Publishing: Edit |
     | Add a note | Edit on that kind of deliverable, or QA, Client approvals or Publishing |

Nothing else is needed on the server: Caddy passes `/mcp`, `/oauth/…` and `/.well-known/…` to the hub like every other
page.

## Connecting Claude (everyone, once)

1. In Claude (claude.ai or the desktop app): **Settings → Connectors → Add custom connector**.
   On a Team or Enterprise plan an owner may have to add it for the organization first; each person then connects it.
2. Name: `Whissel Hub`. URL: the hub's address followed by `/mcp`, for example `https://hub.example.com/mcp`.
   Leave the advanced settings (client ID and secret) empty.
3. Press **Connect**. The hub's page opens: sign in with your hub username and password (Claude never sees them), check
   that it says **Connect Claude?** and your name, then press **Allow**.
4. In a chat, make sure Whissel Hub is turned on in the chat's tools menu.

## Connecting Grok

Same steps, if your Grok plan lets you add a custom connector (an MCP server): the same address ending in `/mcp`, no
client ID or secret, then sign in on the hub's page and check that it says **Connect Grok?** before you press Allow.

The hub only sends people back to Claude's and Grok's own addresses (claude.ai, claude.com, anthropic.com, grok.com,
x.ai). If Grok can't connect, the hub's log says why: `journalctl -u whissel-hub | grep connector` on the server.
A line like `refused an app registering with the redirect https://…` means Grok uses an address the hub doesn't know
yet: add its host to `CONNECTOR_REDIRECT_HOSTS` in `.env` (comma-separated, for example `CONNECTOR_REDIRECT_HOSTS=grok.example.com`)
and restart the hub. Only add hosts that belong to an app the team uses.

## What to tell the bots

Paste this into each bot's instructions (the Project's instructions in Claude, the custom instructions in Grok):

> Save your work in Whissel Hub with the Whissel Hub connector, not in the Google Sheet. Find the deliverable with
> list_deliverables (stage to_write) and read its keyword, brief and any QA or client feedback with get_deliverable.
> Save with save_draft: the H1 headline (h1), the article in Markdown (## for sections, no title heading, no images),
> plus the meta title, meta description and URL slug. Never replace an article that's already there without asking me
> first. Once everything is saved, the hub adds photos from the client's library and sends it to QA1 by itself; tell me
> if it says it stayed at Writing instead (no photo's tags matched), so I can add one.

For an agent that works through the writing queue on its own (the keywords moved to Ready to write on the client's page), use
this instead, with the agency's ai-content-creation skill installed. Turn the Claude API writer off on the server
(`AI_WRITER` unset) so the two don't race for the same keywords:

> Work through the Whissel Hub writing queue with the Whissel Hub connector. Call list_queue and take the keywords
> oldest first, one at a time. For each: read it with get_deliverable and follow its writing_prompt (if it's null, say
> so in a note on the item with add_note), writing it with /ai-content-creation, strictly following the skill. If you find cannibalization with the client's site or the other deliverables, or the
> keyword can't be written as planned, call flag_keyword with the reason and the overlapping pages, and move on. If it
> says write_anyway, take an angle that doesn't compete and don't flag it again. Otherwise save it with save_draft:
> h1, article_markdown (## sections, no title heading, no images), meta_title, meta_description and url_slug. The
> hub adds library photos and sends it to QA1. The skill's wrapper (keywords, schema, entity summary, editor notes)
> goes in add_note, never in the article. When list_queue is empty, stop.

For bots that publish or check indexing, add:

> Once it's live, save the address with save_live_url. After checking Google, record it with record_indexing.
> Leave a note with add_note when something needs a person.

## What a bot can do

| Tool | What it does |
|---|---|
| `list_clients` | The active clients and their deliverable types; also says who it's signed in as and whether it can save |
| `list_deliverables` | A client's deliverables, filtered by month, type, stage (to write, in QA, with the client, approved, live) or a word |
| `list_queue` | The writing queue: every keyword Ready to write, across clients, oldest first, with the client, type, intent, the team's notes, any "write anyway" note and `has_writing_prompt`. Only the ones the person may write |
| `flag_keyword` | Hands a queued keyword back to the team with a reason (cannibalization, doesn't fit): it goes back to Planned and the reason shows on the client's page |
| `get_client_strategy` | A client's strategy as their Strategy tab shows it, as Markdown (each section a `#` heading), all of it or one `section`: version, status, last updated, a link. Needs Strategy: View. Read only |
| `get_deliverable` | One deliverable: keyword, title, `writing_prompt` (the Content writing page's prompt, filled in, from the same function, `src/lib/writingPrompt.ts`; null with `writing_prompt_note` when there's none, as for GBP posts), brief, the H1 and the article (Markdown), meta fields, QA and client feedback, live URL |
| `add_deliverables` | Adds planned deliverables to a month, one per keyword; keywords the client already has are skipped |
| `save_draft` | Saves the H1, the article, meta title, meta description, slug, title, keyword, category (GBP posts: the post copy and button) while it's with the writer. The first article moves it to Writing, which takes it out of the queue. Once a first draft has every field, it gets library photos by their tags and goes to QA1 (with no matching photo it stays at Writing for the person to add one); `send_to_qa: false` keeps it with the writer |
| `save_live_url` | Saves the live address once it's approved; on an approved or scheduled page it also marks it published (needs Publishing: Edit; `mark_published: false` only saves the address) |
| `record_indexing` | Records whether Google has indexed the page, with a note on what was checked |
| `add_note` | A team-only note in the deliverable's History |
| `list_client_images` | A client's image library, newest first: id, file name, address (opens only for people signed in), alt text, description, tags, size, added on and by, how many deliverables use it; search, `tag`, `limit` and `offset`; and the client's tags with their counts. Needs Image library: View (or Marketing Hub) |
| `add_client_images` | Saves 1 to 20 photos from links the person gives (direct https image links, Google Drive or Dropbox file links) as the hub's own copies in the client's library, with a file name, alt text, description and tags. Each link gets added, skipped (that exact file is already there) or failed, with the reason. Needs Image library: Edit (or Marketing Hub: Edit) |
| `update_client_image` | One photo's file name, alt text, description or tags (`tags` replaces them, `add_tags` / `remove_tags` change only those) |
| `tag_client_images` | Adds or removes tags on up to 100 photos of one client at once |
| `delete_client_image` | Deletes one photo as the Images tab does (it comes off its deliverables and is archived). Marked destructive; the bot is told to ask the person first |

- **Articles:** the bot writes ordinary Markdown with `##` for sections and `###` below them. The headline is the
  deliverable's H1 field (`h1`), shown above the article. A `#` title at the top of the article is taken off: it becomes
  the H1 when the deliverable has none yet, and otherwise the H1 stays as it is (the bot sends `h1` to change it), so
  resending an article can't undo an H1 someone changed in the hub. Images in the Markdown are left out too: photos
  only come from the client's own library. When a first draft is complete and has no photos yet, the hub picks up to
  three (one for GBP posts, two for other pages) whose tags match the keyword, H1 and headings, with each photo's
  library alt text, and sends it to QA1. The QA1 rule still applies: the person whose bot wrote it can't pass it. An article that's already there is only replaced when the bot says so
  (`replace_article`), and the bot is told to ask first.
- **Images from links:** `add_client_images` downloads each file on the hub's server and keeps its own copy (never just
  the link), in `src/lib/remoteImage.ts`. Share links become direct downloads (Drive: `drive.usercontent.google.com`;
  Dropbox: `dl=1`, keeping `rlkey`); folder links, Google Docs and web pages are refused with a reason. Only https; every
  address a host resolves to is checked when the connection is made, so private, local, link-local and cloud metadata
  addresses (IPv4 and IPv6, including mapped forms) are never reached, and again on each redirect (5 at most). 25 MB at
  most, enforced while it streams, 30 seconds per link. The type comes from the file's bytes, with the Images tab's
  types (JPEG, PNG, WebP, GIF, AVIF; no SVG); a sign-in or virus-scan page is reported as not publicly accessible, HEIC
  as "export it as JPEG". Exact copies are spotted by a hash of the downloaded file (`library_images.content_sha256`,
  migration 0027, also set by uploads and the Drive import; photos from before it have none, so they can't be matched).
  Drafts still only use photos from the client's library.
- **Only while it's with the writer:** once a deliverable is in QA, with the client or approved, drafts can only be
  changed in the hub. QA sends work back to the writer as usual.
- **SEO deliverables only:** strategies, monthly reports, leads, tasks and the Marketing Hub aren't in the connector.
- **The History is team only.** Clients never see notes or who saved what.

## Cutting someone off

- **Yourself:** **Your account → Claude and Grok → Disconnect**.
- **A super admin, for anyone:** **Agency Hub → Users → (the person) → Claude and Grok → Disconnect**. Setting their
  Claude and Grok connector access to None stops every app they connected on its next request.
- These also end a person's connections: changing their password (or a super admin resetting it), Sign out everywhere,
  and deactivating the login. Connecting again is the same three steps as the first time.
- A connection nobody uses for 30 days ends by itself. Connecting and disconnecting are recorded in the person's history
  on the Users page.

## When something goes wrong

| The bot or the hub says | What to do |
|---|---|
| "Your login doesn't have the Claude and Grok connector yet" (on the hub's page) | A super admin turns it on in Page access |
| "Change your password first" (on the hub's page) | Sign in to the hub, choose your new password, then connect again |
| "Your connector access is View" | Ask a super admin for Edit |
| "Changing a … deliverable needs Content editor: Edit" (or another page) | That's the person's own page access: a super admin can change it |
| "It's at QA1 now, so it can only be changed in the hub" | Expected: it has left the writer |
| "It already has an article" | Check with the person, then the bot can send it again with replace_article |
| The connector stopped working, or asks to connect again | Connect again (Settings → Connectors). It happens after a password change, Sign out everywhere, a disconnect, 30 days unused or a new hub address |
| "Something went wrong in the hub" | A real error: it's in the hub's log and in Sentry (if set up) |

## How it works

For whoever looks after the hub.

- The hub is its own sign-in server for the connector (OAuth 2.1 with PKCE, the way Claude's and Grok's connectors
  expect). Apps register on their own (dynamic registration or a client metadata document); an app's name comes from
  the address it sends people back to, never from what it calls itself.
- Addresses: `/mcp` (the tools), `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`
  (how apps find the rest), `/oauth/register`, `/oauth/authorize` (the hub's Allow page), `/oauth/token`, `/oauth/revoke`.
- Access tokens last an hour and refresh tokens 30 days; each refresh replaces both. A replaced refresh token that comes
  back later ends the connection (someone copied it). Codes last 5 minutes and work once. The hub keeps only sha256
  hashes of codes, tokens and app secrets.
- Every request checks that the person is still active, signed in (the same `session_version` as their sessions) and
  allowed to use the connector; then each tool checks their page access like the hub's own pages and actions.
- Settings: `AUTH_URL` (the public address, required), `AUTH_SECRET` (also signs the Allow page), `CONNECTOR_REDIRECT_HOSTS`
  (optional, more app hosts). Registration, sign-in and token requests are rate limited per address.
- Code: `src/lib/oauth.ts` (sign-in and tokens), `src/lib/connector.ts` (the tools), `src/app/mcp`, `src/app/oauth`,
  `src/app/.well-known`. Tables (migration 0017): `oauth_clients`, `oauth_codes`, `app_connections`; and `item_events.via`
  records the app.

## Turning off the Sheets import

Once everyone's bots save in the hub, stop the nightly import from the Google Sheets: remove `SHEETS_SYNC=on` from the
server's `.env` (or set `SHEETS_SYNC=off`). The nightly run reads `.env` each time, so nothing needs restarting. Until
then, the import keeps bringing in what's still written in the Sheets.
