// The prompt for writing a planned keyword: the Content writing page shows it for the team to paste into Claude, and the
// connector's get_deliverable returns the same text as writing_prompt. Both call writingPrompt, so the two can't drift
// apart. Built from the deliverable each time (nothing is stored), the same before and after the keyword is written.
// Plain module (no server-only).
import type { ContentType } from '@/db/schema'
import { SEO_KINDS } from './format'
import { cap, hasIntent, intentLabel, typeOne } from './seo'

// the types that have a prompt: every SEO type except GBP posts
export const PROMPT_KINDS = SEO_KINDS.filter((k) => k !== 'gbp')

export type PromptItem = {
  id: string; kind: string; keyword: string | null; title: string | null; intent: string | null
  client: string; website: string | null; contentTypes: ContentType[]
}

// the prompt, or null with the reason there isn't one
export function writingPrompt(i: PromptItem): { prompt: string; note: null } | { prompt: null; note: string } {
  if (!PROMPT_KINDS.includes(i.kind)) {
    return { prompt: null, note: i.kind === 'gbp' ? 'GBP posts have no writing prompt: the Content writing page only has prompts for keyword pages and blogs.' : 'This type has no writing prompt.' }
  }
  const keyword = i.keyword || i.title
  if (!keyword) return { prompt: null, note: 'It has no keyword or working title yet, so there’s nothing to write the prompt for. The team adds one on the Plan tab.' }
  const type = cap(typeOne(i, i.kind))
  return {
    note: null,
    prompt: [
      `/ai-content-creation write the full piece for this keyword:`,
      keyword,
      ...(hasIntent(i.kind) ? [`Intent: ${intentLabel(i.intent) ?? '[]'}`] : []), // blogs only, chosen when it was planned
      type,
      `Client: ${i.client}${i.website ? ` (${i.website})` : ''}`,
      '',
      'Note: check for cannibalization please. If cannibalization is detected, don’t proceed.',
      '',
      'Note: Strictly follow all the instructions in the skill before delivering a final output.',
      '',
      `When it’s done, save it to the Whissel Hub with the connector (save_draft) on deliverable ${i.id} (${i.client} · ${keyword}): the H1, the article, the meta title, the meta description and the URL slug, with the skill’s wrapper as team notes (add_note). The hub then adds photos from the library and sends it to QA1: tell me which photos it added, or if none matched (it then stays at Writing for me to add one).`,
    ].join('\n'),
  }
}
