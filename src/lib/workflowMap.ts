// The SEO SOP as one map (Agency Hub → Workflows → Map): every area of work as a row, run through the same columns.
// Plain data. A box with `flow` + `step` is a step of a stored workflow: the map shows the people set for it on the
// Workflows page (and its checklist length), so it follows the settings by itself. Everything else is text: keep it in
// line with the hub whenever the deliverable flow changes (src/lib/seo.ts, src/lib/workflow.ts, the plan, the AI writer).

export type MapKind = 'hub' | 'outside' | 'qa' | 'client' | 'ai'
export type MapBox = {
  col: number // 1–11, see MAP_COLUMNS
  kind: MapKind
  planned?: boolean // planned for the hub, not running yet
  title: string
  text: string
  step?: string // a step of the row's workflow: its people are shown from the settings
}
export type MapLoop = { from: number; to: number; label: string; tone: 'fix' | 'rework' }
export type MapRow = { key: string; name: string; note: string; flow?: string; boxes: MapBox[]; loops?: MapLoop[]; after?: string }

export const MAP_COLUMNS = [
  { title: 'Trigger' }, { title: 'Produce' }, { title: 'Produce' },
  { title: 'QA0', sub: 'AI pre-check' }, { title: 'QA1', sub: 'Peer review' }, { title: 'QA2' }, { title: 'Final QA' },
  { title: 'Client', sub: 'Portal' }, { title: 'Ship' }, { title: 'QA3', sub: 'Verify once live' }, { title: 'Close / hand on' },
] as const

// columns grouped under a heading, drawn as a band down the whole map
export const MAP_GROUPS = [
  { label: 'AI QA', from: 4, to: 4, kind: 'ai' as const },
  { label: 'QA gates', from: 5, to: 7, kind: 'qa' as const },
  { label: 'Client approval', from: 8, to: 8, kind: 'client' as const },
  { label: 'Live check', from: 10, to: 10, kind: 'outside' as const },
]

export const MAP_LEGEND: { label: string; kind: MapKind; planned?: boolean }[] = [
  { label: 'Runs in the SEO Hub', kind: 'hub' }, { label: 'Outside the Hub', kind: 'outside' },
  { label: 'Human QA gate (My work → QA)', kind: 'qa' }, { label: 'Planned for the Hub', kind: 'hub', planned: true },
  { label: 'Client approval (portal)', kind: 'client' }, { label: 'AI QA', kind: 'ai' },
]

const qaLoops = (to: number, back = 'Fail → rework'): MapLoop[] => [{ from: 4, to, label: 'Fail → fix', tone: 'fix' }, { from: 7, to, label: back, tone: 'rework' }]

export const WORKFLOW_MAP: MapRow[] = [
  {
    key: 'onboarding', name: 'Onboarding', note: 'Once per client', flow: 'strategy', loops: qaLoops(3),
    boxes: [
      { col: 1, kind: 'client', title: 'Client · portal', text: 'Onboarding questionnaire, then the access steps the team checks' },
      { col: 2, kind: 'hub', title: 'Mark + Jaden · Hub', text: 'Adds the client, contacts and monthly targets' },
      { col: 3, kind: 'hub', title: 'Mark + Claude', text: 'Builds the strategy from onboarding in the Strategy tab' },
      { col: 4, kind: 'ai', title: 'QA0 · AI checker', text: 'Flags missing sections and gaps; writes the brief every deliverable is checked against' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Peer review: competitors, keywords and content plan' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Signs off the strategy before Final QA' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves the strategy before the client sees it' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Approves the strategy; their notes land on the Strategy tab' },
      { col: 9, kind: 'hub', title: 'Strategy approved', text: 'Locked; its content calendar goes into the plan as Planned, dated in its months' },
      { col: 11, kind: 'hub', title: 'Keyword planning', text: '“Start a new version” reopens it; the client sees the approved one until then' },
    ],
  },
  {
    key: 'keywords', name: 'Keyword planning', note: 'Plan page and My work, each month', after: 'Under 3 months of keywords left shows a warning on the SEO dashboard',
    loops: [{ from: 5, to: 2, label: 'Flagged → back to Planned', tone: 'fix' }],
    boxes: [
      { col: 1, kind: 'hub', title: 'Approved strategy', text: 'Its calendar keywords arrive as Planned in their months' },
      { col: 2, kind: 'hub', title: 'Team · My work → Planning', text: 'Adds what each client is missing next month, from the strategy or typed in, with the blog intent' },
      { col: 3, kind: 'hub', planned: true, title: 'Planned · DataForSEO', text: 'Search volume and keyword research on the Plan page' },
      { col: 4, kind: 'ai', title: 'Cannibalization check', text: 'The AI writer checks the client’s other pages first and flags clashes back to Planned' },
      { col: 5, kind: 'qa', title: 'Sign off', text: 'The final send-off: My work → Send to writing (or the plan) ticks Planned keywords to Ready to write' },
      { col: 9, kind: 'hub', title: 'Ready to write', text: 'Signed-off keywords join the AI queue on Automations; paused or lost clients’ keywords wait there unwritten' },
    ],
  },
  {
    key: 'content', name: 'Content creation', note: 'Blogs, location and service pages', flow: 'content', loops: qaLoops(2), after: 'Live pages feed refreshes',
    boxes: [
      { col: 1, kind: 'hub', title: 'Ready to write', text: 'A keyword signed off on the plan' },
      { col: 2, kind: 'ai', title: 'Claude API writer · Automations', text: 'Writes it as the person who signed it off; failed ones are retried from Automations, nothing by hand' },
      { col: 3, kind: 'hub', title: 'Image library', text: 'Photos picked from the client’s library by their tags; no photo, it waits in My work → Images needed (choose from the library or the client’s live site)' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Issues flagged on the deliverable before anyone reviews' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'QA checklist; can’t pass with a box unticked' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Sign-off; sending back needs a note' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Page and Google preview before the client sees it' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Approves, or asks for changes with a note' },
      { col: 9, kind: 'hub', title: 'Published', text: 'Saving the live URL publishes it; scheduled ones publish on their date each night' },
      { col: 10, kind: 'hub', title: 'QA3 · bot', text: 'Indexing recorded on the deliverable; Mark spot-checks' },
      { col: 11, kind: 'hub', title: 'Recently live', text: 'The client sees it in their portal; History shows every step' },
    ],
  },
  {
    key: 'refresh', name: 'Content refresh', note: 'Pages already live', flow: 'refresh', loops: qaLoops(2),
    boxes: [
      { col: 1, kind: 'hub', title: 'Strategy or plan', text: 'Pages the strategy marks live come in as refreshes (Search Console priority still planned)' },
      { col: 2, kind: 'hub', title: 'Claude (API writer or connector)', text: 'Refresh saved as a draft and sent to QA1; no photo needed' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Same pre-check as new pages' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Compares with the live version' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Sign-off' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before publishing' },
      { col: 9, kind: 'hub', title: 'Published', text: 'Saving the live URL marks the refresh published' },
      { col: 10, kind: 'hub', title: 'QA3 · bot', text: 'Indexing recorded on the deliverable' },
      { col: 11, kind: 'hub', title: 'History', text: 'Refresh logged against the original page' },
    ],
  },
  {
    key: 'technical', name: 'Technical SEO', note: 'Audits and fixes',
    loops: [{ from: 10, to: 9, label: 'Fail → re-fix', tone: 'rework' }],
    boxes: [
      { col: 1, kind: 'hub', planned: true, title: 'Planned · Tina + Peter bots', text: 'Monthly audit and speed checks report into the Hub' },
      { col: 2, kind: 'outside', title: 'MJ · ClickUp', text: 'Each fix becomes a ClickUp task with an owner and due date' },
      { col: 6, kind: 'qa', planned: true, title: 'QA2 · Mark', text: 'Approves each fix (may not be needed)' },
      { col: 7, kind: 'qa', planned: true, title: 'Final QA · Jaden', text: 'Approves the fix list before devs start (may not be needed)' },
      { col: 9, kind: 'outside', title: 'Carlo + Neil', text: 'Make each approved fix by hand in the CMS (no OTTO)' },
      { col: 10, kind: 'hub', planned: true, title: 'Planned · QA3 · MJ + Vera bot', text: 'Re-audit results report into the Hub' },
      { col: 11, kind: 'outside', title: 'MJ · ClickUp', text: 'Task closed in ClickUp' },
    ],
  },
  {
    key: 'gbp', name: 'GMB / local', note: 'Business Profile posts', flow: 'gbp', loops: qaLoops(2),
    boxes: [
      { col: 1, kind: 'hub', planned: true, title: 'Planned · Hub GBP audit', text: 'Content plan from current blogs' },
      { col: 2, kind: 'hub', title: 'Claude (connector)', text: 'Post copy written by Claude and saved through the connector (not the API writer)' },
      { col: 3, kind: 'hub', title: 'Image library', text: 'A photo picked by its tags; needed before QA1' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Posts pre-checked before QA1' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Checks posts against the GBP preview' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Checks the posts' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before client review' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Optional approval' },
      { col: 9, kind: 'hub', title: 'Scheduled → Published', text: 'Marked published on their date each night; posting to Google itself is still planned' },
      { col: 10, kind: 'hub', planned: true, title: 'Planned · QA3 · Cindy bot', text: 'Monthly name, address and phone check logged in the Hub' },
    ],
  },
  {
    key: 'offpage', name: 'Off-page', note: 'Backlinks', after: 'Free backlinks go straight to the team; paid backlinks and disavows go through QA2 and Final QA',
    boxes: [
      { col: 1, kind: 'hub', planned: true, title: 'Planned · Hub backlink audit', text: 'Backlink data pulled in from the DataForSEO API' },
      { col: 2, kind: 'hub', title: 'Team · Hub', text: 'Outreach for backlinks' },
      { col: 3, kind: 'hub', title: 'Team · Hub', text: 'Classified backlinks stored on the client' },
      { col: 6, kind: 'qa', title: 'QA2 · Mark', text: 'Approves disavows and paid spend' },
      { col: 7, kind: 'qa', title: 'Final QA · Jaden', text: 'Approves disavows and paid spend' },
      { col: 9, kind: 'outside', title: 'Team', text: 'Acquire links, paid listings, disavow' },
      { col: 10, kind: 'outside', title: 'QA3 · Team', text: 'New links live and indexed' },
      { col: 11, kind: 'outside', title: 'Team', text: 'Monthly backlink report' },
    ],
  },
  {
    key: 'report', name: 'Monthly reporting', note: 'One report per client', flow: 'report', loops: qaLoops(2, 'Fail → fix the report'),
    boxes: [
      { col: 1, kind: 'hub', title: 'Nightly pull', text: 'Search Console, GA4 and Business Profile saved for each client and month' },
      { col: 2, kind: 'hub', title: 'Mark · Monthly reports', text: 'The numbers are already in; Mark adds the overview, a note per section and next steps' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Every figure and claim checked against the synced numbers for the right client and month' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Read-through before QA2' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Reviews the report after QA1' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before the report is sent' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'The client sees the numbers; Darcy emails them the link' },
      { col: 11, kind: 'outside', title: 'MJ · ClickUp', text: 'Monthly recommendations' },
    ],
  },
]
