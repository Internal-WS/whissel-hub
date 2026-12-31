# The Claude API writer

Planned keywords are written by Claude through the API once the team approves them, and go to QA1 on their own.

## How it works

1. **Plan.** Keywords are planned on the client's page, under each type's months (or chosen from the strategy with
   **Choose from strategy**); blogs get their search intent, agreed with the client.
2. **Approve.** On the same tab, someone with **Content calendar: Sign off** ticks keywords and sends them to
   **Ready to write**. The article is saved as
   the person who approved it, so they also need Edit on that kind of deliverable (Content editor: Edit). Blogs without
   a search intent can't be approved yet. A Ready to write keyword can be taken back to Planned until Claude starts on it.
3. **Write.** Every few minutes the hub takes the next approved keyword, oldest approval first, and has Claude write
   it in one go with the **ai-content-creation** skill, the way the team does in Claude's app. It first checks the
   client's website and every other deliverable in the hub for cannibalization. If it finds some, or the keyword
   doesn't fit the client, Claude stops and the keyword goes back to **Planned**, flagged, with the reason on the Plan
   page. Otherwise it delivers the H1, the article, the meta title, the meta description, the URL slug, and
   the skill's wrapper (keywords, schema recommendations, entity summary, editor notes) as team notes.
4. **Save and send on.** The article is saved like anything else (`sanitizeDoc` + `storedArticle`), the team notes go
   in the History (split into notes of up to 2,000 characters), photos are added from the client's library by their tags, and it goes
   to QA1 with the AI check (it's at Writing as soon as the article is saved). With no matching photo it stays at Writing,
   under "Drafts to send to QA1" on Content writing, for someone to add one. The History says "Name, using Claude API".

On a flagged keyword, **Write anyway** puts it back at Ready to write, with Claude told that the team checked the
overlap and wants an angle that doesn't compete; **Check again** runs it as before. One that failed stays Ready to
write with the reason: **Retry**, or write it by hand on Content writing (the prompt and the connector).

GBP posts aren't written this way. Work QA or the client sent back is never touched by the writer.

## Setting it up on the server

1. In the Claude Console (platform.claude.com), make sure the account behind `ANTHROPIC_API_KEY` has billing set up.
2. In `.env` on the server:
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ANTHROPIC_WORKSPACE_ID=wrkspc_...   # only for a key made for the whole organization, not inside a workspace
   AI_WRITER=on
   AI_WRITER_DAILY_USD=25              # the most it may spend a day, Toronto time
   ```
   Optional: `AI_WRITER_EVERY_MIN` (default 3), `AI_WRITER_EFFORT` (default high), `AI_MODEL` (default claude-opus-5-5).
   The values are read forgivingly (`src/lib/writerEnv.ts`): spaces and quotes are ignored and `AI_WRITER` takes on,
   true, yes or 1. Without the workspace id, an organization-wide key gets 400 "not scoped to a workspace".
3. `pnpm db:migrate` (migrations 0023 and 0024), then restart the hub. The log says `[writer] on: …`.
4. In **Agency Hub → Claude skills** (super admins): Test connection, then upload the skill's folder or .zip (the one
   in this repo, `.claude/skills/ai-content-creation`, which saves to the hub; not the DOCX version) and click
   **Use for writing**. Each upload is a new version, stored in the hub (`ai_skill_versions`) and sent to the Claude API
   (`src/lib/skills.ts`); the writer uses the version in use ("latest", or an older one pinned with Use this version).
   A skill already made in the Console can be linked by its `skill_…` id instead. Until a skill is chosen here, the
   writer falls back to `AI_SKILL_WRITING` in `.env`. Skills belong to the workspace the key reaches.
   `pnpm ai:skills list|upload` still works from the command line, but uploads made there aren't tracked on the page.
5. Give the people who approve keywords Content calendar: Sign off (Agency Hub → Users → Page access).
   Until everything is in place, the client's type tabs say what's still needed.

Leave `AI_WRITER` off on laptops: only the server that should spend runs it.

## What it costs

Each run is kept in `ai_runs` with the tokens, web searches and an estimated cost; the client's type tabs show today's spend
against the cap. Once the day's estimate reaches `AI_WRITER_DAILY_USD`, approved keywords wait until the next day.
The estimate uses Claude Opus 5.5's prices ($4 / $20 per million tokens in / out, $10 per 1,000 web searches) and
leaves out code execution time for the skills; the Console has the real bill. Claude thinks at effort "high" by default
(`AI_WRITER_EFFORT=medium` costs less). If Claude declines a request, the API tries a fallback model in the same
call (`fallbacks: "default"`); that run is priced at the higher Claude Opus 5 rate so the cap holds.

If the API is busy or can't be reached, the keyword goes back in the queue (three tries); anything else marks it
failed with a short reason. A restart in the middle of a run marks that keyword failed, to retry.
