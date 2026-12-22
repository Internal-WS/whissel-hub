// Who may open which page, and what they may do there: Agency Hub → Users → Page access (super admins only).
// The pages and levels follow the SEO SOP (docs/SEO-SOP-SPEC.md, section 4). Super admins can always do everything.
// Plain data and functions, no database: the Users pages, the seed and `pnpm users` use it as well as the server.
import { isMkt } from './format'

export type Level = 'none' | 'view' | 'edit' | 'signoff' | 'edit_signoff'
export type Ability = 'view' | 'edit' | 'signoff'

const SIMPLE = ['none', 'view', 'edit'] as const satisfies readonly Level[]

export const PAGES = [
  { key: 'clients', label: 'All clients', levels: SIMPLE, hint: 'The client lists and each client’s overview. Edit: add clients, client settings, portal logins, archiving.' },
  { key: 'onboarding', label: 'Client onboarding', levels: SIMPLE, hint: 'The Onboarding list and each client’s onboarding steps. Edit: start, change and finish onboarding.' },
  { key: 'strategy', label: 'Strategy', levels: SIMPLE, hint: 'Each client’s Strategy tab. Edit: write and change sections, reply to client notes, the AI brief.' },
  {
    key: 'calendar', label: 'Content calendar', levels: ['none', 'view', 'edit', 'signoff', 'edit_signoff'],
    hint: 'The deliverables calendar. Edit: plan a month. Sign off: approve planned keywords on the Plan tab, so Claude writes them (the article is saved as the person who approved it, so they also need Edit on that kind of deliverable).',
  },
  { key: 'content', label: 'Content editor', levels: SIMPLE, hint: 'Deliverables other than GBP posts. Edit: add and write them, send them to QA, images, files.' },
  { key: 'writing', label: 'Content writing', levels: SIMPLE, hint: 'The Content writing page: planned keywords with no article yet, what Claude is writing, flagged or couldn’t write, and the prompts to write one by hand in Claude. Search intent is chosen when blogs are planned; changing a deliverable needs Content editor: Edit.' },
  { key: 'gbp', label: 'GBP posts', levels: SIMPLE, hint: 'Google Business Profile posts. Edit: the same as the content editor, for GBP posts.' },
  { key: 'images', label: 'Image library', levels: SIMPLE, hint: 'Each client’s photos. Edit: upload, tag and delete them.' },
  {
    key: 'qa', label: 'QA', levels: ['none', 'view', 'edit', 'signoff', 'edit_signoff'],
    hint: 'The QA queue. Sign off: pass or send back at the QA steps the person does (set on Workflows), for deliverables, strategies and monthly reports. Edit: fix a deliverable while it’s in QA.',
  },
  { key: 'approvals', label: 'Client approvals', levels: SIMPLE, hint: 'What’s waiting on the client. Edit: record the client’s answer when they reply by email or phone.' },
  { key: 'publishing', label: 'Publishing', levels: SIMPLE, hint: 'Approved work ready to go live. Edit: publish dates, live links, marking it scheduled and published.' },
  { key: 'reports', label: 'Monthly reports', levels: SIMPLE, hint: 'The monthly SEO reports. Edit: start a month’s report, write the commentary, refresh its numbers and send it to QA.' },
  { key: 'analytics', label: 'Analytics', levels: SIMPLE, hint: 'Search Console, GA4 and Business Profile numbers. Edit: link a client’s accounts and pull now.' },
  { key: 'marketing', label: 'Marketing Hub', levels: ['none', 'edit'], hint: 'The whole Marketing Hub (deliverables, QA, leads, ads, reports), as it works today. Not split by page yet.' },
  {
    key: 'connector', label: 'Claude and Grok connector', levels: SIMPLE,
    hint: 'Using the hub from Claude or Grok (docs/connector.md). View: the bot can read plans and deliverables. Edit: it can also add deliverables and save drafts, live URLs, indexing checks and notes. It always works as this person, within their other page access, and can’t pass QA or approve.',
  },
] as const satisfies readonly { key: string; label: string; levels: readonly Level[]; hint: string }[]

export type PageKey = (typeof PAGES)[number]['key']
export type PageAccess = Partial<Record<PageKey, Level>>

export const LEVEL_LABEL: Record<Level, string> = { none: 'No access', view: 'View', edit: 'Edit', signoff: 'Sign off', edit_signoff: 'Edit + sign off' }
const ABILITIES: Record<Level, readonly Ability[]> = {
  none: [], view: ['view'], edit: ['view', 'edit'], signoff: ['view', 'signoff'], edit_signoff: ['view', 'edit', 'signoff'],
}

type Person = { agencyRole: string | null; pageAccess?: PageAccess | null } | null | undefined

// may this person do this on this page? Client logins never; super admins always
export function can(me: Person, page: PageKey, ability: Ability = 'view'): boolean {
  if (!me?.agencyRole) return false
  if (me.agencyRole === 'super_admin') return true
  const level = me.pageAccess?.[page]
  return !!level && (ABILITIES[level] ?? []).includes(ability)
}
export const levelOf = (me: Person, page: PageKey): Level =>
  !me?.agencyRole ? 'none' : me.agencyRole === 'super_admin' ? (PAGES.find((p) => p.key === page)!.levels.at(-1) as Level) : (me.pageAccess?.[page] ?? 'none')

// only real pages and the levels each one offers; "No access" is left out (missing means none)
export function cleanAccess(raw: Record<string, unknown>): PageAccess {
  const out: PageAccess = {}
  for (const p of PAGES) {
    const v = raw[p.key]
    if (typeof v === 'string' && v !== 'none' && (p.levels as readonly string[]).includes(v)) out[p.key] = v as Level
  }
  return out
}
// "Strategy: View → Edit" for each page that changed, for the audit log
export function accessChanges(before: PageAccess | null | undefined, after: PageAccess): string[] {
  return PAGES.filter((p) => (before?.[p.key] ?? 'none') !== (after[p.key] ?? 'none'))
    .map((p) => `${p.label}: ${LEVEL_LABEL[before?.[p.key] ?? 'none']} → ${LEVEL_LABEL[after[p.key] ?? 'none']}`)
}

// starting points, from the people in the SOP; anything can be changed afterwards on the access page
export const PRESETS: { key: string; label: string; who: string; access: PageAccess }[] = [
  {
    key: 'management', label: 'Management', who: 'Jaden, Mark, Bailey',
    access: { clients: 'edit', onboarding: 'edit', strategy: 'edit', calendar: 'edit_signoff', content: 'edit', writing: 'edit', gbp: 'edit', images: 'edit', qa: 'edit_signoff', approvals: 'view', publishing: 'edit', analytics: 'edit', reports: 'edit', marketing: 'edit' },
  },
  {
    key: 'client_comms', label: 'Client communication', who: 'Darcy',
    access: { clients: 'view', onboarding: 'view', strategy: 'view', calendar: 'view', qa: 'signoff', approvals: 'edit', analytics: 'view', reports: 'view' },
  },
  {
    key: 'content', label: 'Content and keywords', who: 'Mercy',
    access: { clients: 'view', strategy: 'view', calendar: 'edit', content: 'edit', writing: 'edit', gbp: 'edit', images: 'view', qa: 'signoff', analytics: 'view' },
  },
  {
    key: 'content_qa', label: 'Content QA, images and GBP', who: 'MJ',
    access: { clients: 'view', strategy: 'view', calendar: 'edit', content: 'edit', writing: 'edit', gbp: 'edit', images: 'edit', qa: 'signoff', publishing: 'view', analytics: 'view' },
  },
  {
    key: 'publishing', label: 'Developers and publishing', who: 'Carlo, Neil',
    access: { clients: 'view', calendar: 'view', images: 'view', publishing: 'edit' },
  },
  {
    key: 'view', label: 'View only', who: 'Someone new',
    access: { clients: 'view', onboarding: 'view', strategy: 'view', calendar: 'view', content: 'view', writing: 'view', gbp: 'view', images: 'view', qa: 'view', approvals: 'view', publishing: 'view', analytics: 'view', reports: 'view' },
  },
]
export const presetAccess = (key: unknown): PageAccess => ({ ...(PRESETS.find((p) => p.key === key) ?? PRESETS.find((p) => p.key === 'view')!).access })

// ── deliverables
// the page a deliverable belongs to: the Marketing Hub's work, GBP posts, or the content editor
export const itemPage = (kind: string): PageKey => (isMkt(kind) ? 'marketing' : kind === 'gbp' ? 'gbp' : 'content')
// a page of one hub: the Marketing Hub has one level for everything in it
export const hubPage = (hub: 'seo' | 'marketing', page: PageKey): PageKey => (hub === 'marketing' ? 'marketing' : page)

const IN_QA = ['peer_qa', 'internal_qa', 'final_qa']
// getting a deliverable live is publishing's job; every other move by hand is the writer's
export const PUBLISH_MOVES = ['scheduled', 'published', 'optimized']

// what someone may do with one deliverable. Anyone who works on it at some step (QA, the client, publishing) can open it
// to read; changing it takes Edit on its page, or QA Edit while it's in QA.
export function itemRights(me: Person, kind: string, status: string) {
  if (isMkt(kind)) {
    const m = can(me, 'marketing', 'edit')
    return { open: m, edit: m, publish: m, client: m, signoff: m, comment: m }
  }
  const page = itemPage(kind)
  const edit = can(me, page, 'edit') || (IN_QA.includes(status) && can(me, 'qa', 'edit'))
  const publish = can(me, 'publishing', 'edit'), client = can(me, 'approvals', 'edit'), signoff = can(me, 'qa', 'signoff')
  return {
    open: can(me, page) || can(me, 'qa') || can(me, 'approvals') || can(me, 'publishing'),
    edit, publish, client, signoff,
    comment: edit || publish || client || signoff || can(me, 'qa', 'edit'),
  }
}
export const canMove = (r: ReturnType<typeof itemRights>, to: string) => (PUBLISH_MOVES.includes(to) ? r.publish : r.edit)

// ── where to send someone: their first page, and each hub's first page they can open (null = not that hub)
export function hubLinks(me: Person) {
  const first = (...pairs: [boolean, string][]) => pairs.find(([ok]) => ok)?.[1] ?? null
  return {
    seo: first([can(me, 'clients'), '/seo'], [can(me, 'qa'), '/seo/qa'], [can(me, 'publishing'), '/seo/publishing']),
    marketing: first([can(me, 'marketing'), '/marketing']),
    agency: first([can(me, 'clients'), '/agency'], [can(me, 'analytics'), '/agency/analytics'], [can(me, 'onboarding'), '/agency/onboarding']),
  }
}
export function homeFor(me: Person) {
  const h = hubLinks(me)
  return h.agency === '/agency' ? '/agency' : h.seo ?? h.marketing ?? h.agency ?? '/account'
}
