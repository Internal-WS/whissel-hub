// The SEO SOP as one map (Agency Hub → Workflows → Map): every area of work as a row, run through the same columns.
// Plain data. A box with `flow` + `step` is a step of a stored workflow: the map shows the people set for it on the
// Workflows page, so it follows the settings. Everything else is the SOP as written, built or not.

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
  { label: 'Human QA gate (in the QA queue)', kind: 'qa' }, { label: 'Planned for the Hub', kind: 'hub', planned: true },
  { label: 'Client approval (portal)', kind: 'client' }, { label: 'AI QA', kind: 'ai' },
]

const qaLoops = (to: number, back = 'Fail → rework'): MapLoop[] => [{ from: 4, to, label: 'Fail → fix', tone: 'fix' }, { from: 7, to, label: back, tone: 'rework' }]

export const WORKFLOW_MAP: MapRow[] = [
  {
    key: 'onboarding', name: 'Onboarding', note: 'Once per client', flow: 'strategy', loops: qaLoops(3),
    boxes: [
      { col: 1, kind: 'outside', title: 'Client via Darcy', text: 'Onboarding questionnaire' },
      { col: 2, kind: 'hub', title: 'Mark + Jaden · Hub', text: 'Adds the client, contacts and monthly targets' },
      { col: 3, kind: 'hub', title: 'Mark + Claude', text: 'Builds the strategy from onboarding in the Strategy tab' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Flags missing sections, gaps and facts to check' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Peer review: competitors, keywords and content plan' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Signs off the strategy before Final QA' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves the strategy before the client sees it' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Approves the strategy; their notes land on the Strategy tab' },
      { col: 9, kind: 'hub', title: 'Strategy tab', text: 'Approved strategy locked; monthly planning starts' },
    ],
  },
  {
    key: 'keywords', name: 'Keyword planning', note: 'Monthly meeting with the client', after: 'Fills next month’s calendar',
    loops: [{ from: 4, to: 3, label: 'Fail → fix', tone: 'fix' }],
    boxes: [
      { col: 1, kind: 'hub', title: 'Jaden · monthly call', text: 'Same call as the report review; the client approves next month’s keywords' },
      { col: 3, kind: 'hub', planned: true, title: 'Planned · Mercy + Connie', text: 'Keyword research and clustering in the Hub from DataForSEO data' },
      { col: 4, kind: 'ai', planned: true, title: 'Planned · QA0 map check', text: 'Flags duplicate and cannibalised keywords before Plan a month' },
      { col: 5, kind: 'qa', title: 'QA1 · Mercy', text: 'Checks the clusters and keyword map before Mark' },
      { col: 6, kind: 'qa', title: 'QA2 · Mark', text: 'Signs off the month’s keyword map' },
      { col: 7, kind: 'qa', title: 'Final QA · Jaden', text: 'Approves the month’s keyword map' },
      { col: 9, kind: 'hub', title: 'Plan a month', text: 'Approved topics fill the content calendar; no Progress Sheet' },
    ],
  },
  {
    key: 'content', name: 'Content creation', note: 'Blogs, location and service pages', flow: 'content', loops: qaLoops(2), after: 'Live pages feed refreshes',
    boxes: [
      { col: 1, kind: 'hub', title: 'Content calendar', text: 'A planned topic is ready this month' },
      { col: 2, kind: 'hub', title: 'Claude (writer access)', text: 'Checks the calendar, writes, saves the draft and sends it to QA' },
      { col: 3, kind: 'hub', title: 'MJ · Image library', text: 'Adds images to the Hub’s library and sets the featured image; no Figma' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Issues flagged on the deliverable before anyone reviews' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'QA checklist; can’t pass with a box unticked' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Sign-off; sending back needs a note' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Page and Google preview before the client sees it' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Approves, or asks for changes with a note' },
      { col: 9, kind: 'hub', title: 'Publishing bots', text: 'Run by Carlo + Neil; publish only approved work and save the live URL' },
      { col: 10, kind: 'hub', title: 'QA3 · bot', text: 'Indexing recorded on the deliverable; Mark spot-checks' },
      { col: 11, kind: 'hub', title: 'Recently live', text: 'The client sees it in their portal; History shows every step' },
    ],
  },
  {
    key: 'refresh', name: 'Content refresh', note: 'Pages already live', flow: 'refresh', loops: qaLoops(2),
    boxes: [
      { col: 1, kind: 'hub', planned: true, title: 'Analytics tab', text: 'Synced Search Console data shows pages losing clicks, for priority' },
      { col: 2, kind: 'hub', title: 'Claude (writer access)', text: 'Refresh saved as a draft and sent to QA' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Same pre-check as new pages' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Compares with the live version' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Sign-off' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before publishing' },
      { col: 9, kind: 'hub', title: 'Publishing bots', text: 'Run by Carlo + Neil; update the live page' },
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
      { col: 2, kind: 'hub', title: 'Claude (writer access)', text: 'GBP posts drafted into the Hub and sent to QA' },
      { col: 3, kind: 'hub', title: 'MJ · Image library', text: 'Picks each post’s image from the Hub’s library' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Posts pre-checked before QA1' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Checks posts against the GBP preview' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Checks the posts' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before client review' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'Optional approval' },
      { col: 9, kind: 'hub', planned: true, title: 'Planned · Google API', text: 'Approved posts scheduled to the Business Profile from the Hub' },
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
      { col: 1, kind: 'hub', title: 'Analytics connections', text: 'Search Console and GA4 synced nightly for each client' },
      { col: 2, kind: 'hub', title: 'Mark · client overview', text: 'The month’s numbers are already in the Hub; Mark adds the overview and notes' },
      { col: 4, kind: 'ai', title: 'QA0 · AI notes', text: 'Every figure and claim checked against the synced numbers for the right client and month' },
      { col: 5, kind: 'qa', step: 'qa1', title: 'QA1', text: 'Read-through before QA2' },
      { col: 6, kind: 'qa', step: 'qa2', title: 'QA2', text: 'Reviews the report after QA1' },
      { col: 7, kind: 'qa', step: 'final_qa', title: 'Final QA', text: 'Approves before the report is sent' },
      { col: 8, kind: 'client', title: 'Client · portal', text: 'The client sees the numbers; Darcy emails them the link' },
      { col: 11, kind: 'outside', title: 'MJ · ClickUp', text: 'Monthly recommendations' },
    ],
  },
]
