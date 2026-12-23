# The Claude API writer

Planned keywords are written by Claude through the API once the team approves them, and go to QA1 on their own.

## How it works

1. **Plan.** Keywords are planned on a client's Plan tab as before (blogs get their search intent, agreed with the client).
2. **Approve.** Under "Write with Claude" on the same tab, someone with **Content calendar: Sign off** approves keywords,
   ticked ones or all of the month's at once. The article is saved as the person who approved it, so they also need
   Edit on that kind of deliverable (Content editor: Edit). Blogs without a search intent can't be approved yet.
   A queued keyword can be taken back until Claude starts on it.
3. **Write.** Every few minutes the hub takes the next approved keyword, oldest approval first, and has Claude write
   it in one go with the **ai-content-creation** skill, the way the team does in Claude's app. It first checks the
   client's website and every other deliverable in the hub for cannibalization. If it finds some, or the keyword
   doesn't fit the client, Claude stops and the keyword comes back **flagged**, with the reason, on the Plan tab and on
   Content writing. Otherwise it delivers the H1, the article, the meta title, the meta description, the URL slug, and
   the skill's wrapper (keywords, schema recommendations, entity summary, editor notes) as team notes.
4. **Save and send on.** The article is saved like anything else (`sanitizeDoc` + `storedArticle`), the team notes go
   in the History (split into notes of up to 2,000 characters), photos are added from the client's library by their tags, and it goes
   to QA1 with the AI check. With no matching photo it waits at Needs image on Content writing. The History says
   "Name, using Claude API".

On a flagged keyword, **Write anyway** sends it back to Claude, told that the team checked the overlap and wants an
angle that doesn't compete; **Check again** runs it as before. On one that failed, **Retry**. Any of them can still
be written by hand on Content writing (the prompt and the connector).

GBP posts aren't written this way. Work QA or the client sent back is never touched by the writer.

## Setting it up on the server

1. In the Claude Console (platform.claude.com), make sure the account behind `ANTHROPIC_API_KEY` has billing set up.
2. Upload the writing skill, which lives in this repo. On the server (or anywhere with the same `.env` key):
   ```
   pnpm ai:skills upload .claude/skills/ai-content-creation
   ```
   It prints an id. To update it later: `pnpm ai:skills upload .claude/skills/ai-content-creation --skill=<its id>`
   (the writer always uses the latest version). `pnpm ai:skills list` shows what's uploaded.
3. In `.env` on the server:
   ```
   AI_WRITER=on
   AI_SKILL_WRITING=<the writing skill's id>
   AI_WRITER_DAILY_USD=25     # the most it may spend a day, Toronto time
   ```
   Optional: `AI_WRITER_EVERY_MIN` (default 3), `AI_WRITER_EFFORT` (default high), `AI_MODEL` (default claude-opus-5-5).
   The values are read forgivingly (`src/lib/writerEnv.ts`): spaces and quotes are ignored, `AI_WRITER` takes on, true,
   yes or 1, and the skill id is also found as `AI_SKILL_WRITER`. Until everything is there, the Plan pages name what's
   missing in `.env`.
4. `pnpm db:migrate` (migration 0023), then restart the hub. The log says `[writer] on: …`
   (`journalctl -u whissel-hub -n 100`), and one line per keyword it writes.
5. Give the people who approve keywords Content calendar: Sign off (Agency Hub → Users → Page access).

Leave `AI_WRITER` off on laptops: only the server that should spend runs it.

## What it costs

Each run is kept in `ai_runs` with the tokens, web searches and an estimated cost; the Plan tab shows today's spend
against the cap. Once the day's estimate reaches `AI_WRITER_DAILY_USD`, approved keywords wait until the next day.
The estimate uses Claude Opus 5.5's prices ($4 / $20 per million tokens in / out, $10 per 1,000 web searches) and
leaves out code execution time for the skills; the Console has the real bill. Claude thinks at effort "high" by default
(`AI_WRITER_EFFORT=medium` costs less). If Claude declines a request, the API tries a fallback model in the same
call (`fallbacks: "default"`); that run is priced at the higher Claude Opus 5 rate so the cap holds.

If the API is busy or can't be reached, the keyword goes back in the queue (three tries); anything else marks it
failed with a short reason. A restart in the middle of a run marks that keyword failed, to retry.
