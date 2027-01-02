// Database tables (Drizzle). Change this file, then run `pnpm db:generate` and `pnpm db:migrate`.
import {
  pgTable, pgEnum, text, timestamp, boolean, integer, uuid, jsonb, date, numeric, primaryKey, uniqueIndex, index,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { PageAccess } from '../lib/access'

// ───────────────────────────────────────────── people and sign-in (usernames and passwords, see src/auth.ts and src/lib/password.ts)
// super_admin = everything, plus people, roles, passwords and page access; team = everyone else at Whissel, who can open the
// pages their page access allows (src/lib/access.ts). The old 'admin' role became team with All clients: Edit (migration 0014).
export const agencyRole = pgEnum('agency_role', ['super_admin', 'team'])

export const users = pgTable('users', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text('name'),
  email: text('email').notNull().unique(),
  username: text('username').notNull(), // signs in with this or the email; unique whatever the case
  passwordHash: text('password_hash'), // scrypt (src/lib/password.ts); null = can't sign in until a super admin sets one
  mustChangePassword: boolean('must_change_password').notNull().default(false), // set when someone else chose the password
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
  sessionVersion: integer('session_version').notNull().default(0), // +1 signs the person out everywhere
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }), // too many wrong passwords
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  deactivatedAt: timestamp('deactivated_at', { withTimezone: true }), // can't sign in; kept for history
  // null = a client login; 'team' and 'super_admin' = Whissel staff
  agencyRole: agencyRole('agency_role'),
  // the team's level on each page (src/lib/access.ts), set by super admins on the Page access page; missing = no access
  pageAccess: jsonb('page_access').$type<PageAccess>().notNull().default(sql`'{}'::jsonb`),
  // SEO QA steps belong to workflows now (workflow_steps.owner, Agency Hub → Workflows); marketing keeps one reviewer
  marketingReviewer: boolean('marketing_reviewer').notNull().default(false), // Marketing QA (Diego)
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('users_username').on(sql`lower(${t.username})`)])

// who changed what about people's accounts (made, edited, password reset, locked, deactivated, deleted). Super admins only.
export const auditLog = pgTable('audit_log', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actor: text('actor'), // name or username at the time, kept if that person is deleted
  action: text('action').notNull(), // e.g. 'user.create', 'user.password_reset', 'user.locked'
  targetUserId: text('target_user_id').references(() => users.id, { onDelete: 'set null' }),
  target: text('target'), // username at the time
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
}, (t) => [index('audit_log_target').on(t.targetUserId, t.at), index('audit_log_at').on(t.at)])

// ───────────────────────────────────────────── clients
export type ContentType = { kind: string; target?: number; label?: string }

export const clientState = pgEnum('client_state', ['active', 'paused', 'lost'])

export const clients = pgTable('clients', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  website: text('website'),
  logoUrl: text('logo_url'),
  active: boolean('active').notNull().default(true),
  // why a client isn't active: paused (may come back) or lost; `active` stays the switch every list reads
  state: clientState('state').notNull().default('active'),
  stateChangedAt: timestamp('state_changed_at', { withTimezone: true }),
  // a test client only this person sees (left out of every list, queue and page for everyone else)
  privateTo: text('private_to').references(() => users.id, { onDelete: 'set null' }),
  // deliverable types and monthly targets, both hubs: [{ kind: 'blog', target: 4 }, { kind: 'ad' }]
  contentTypes: jsonb('content_types').$type<ContentType[]>().notNull().default(sql`'[]'::jsonb`),
  seoClientApproval: boolean('seo_client_approval').notNull().default(true),
  marketingClientApproval: boolean('marketing_client_approval').notNull().default(true),
  reportInPortal: boolean('report_in_portal').notNull().default(false),
  leadsEnabled: boolean('leads_enabled').notNull().default(false),
  leadsInPortal: boolean('leads_in_portal').notNull().default(false),
  leadKey: text('lead_key'), // secret in the website-form webhook address
  metaPageId: text('meta_page_id'), // Facebook Page that owns the client's lead forms
  // analytics sources
  gscSite: text('gsc_site'),
  ga4Property: text('ga4_property'),
  // Google Business Profile locations, e.g. ['accounts/123/locations/456'] (pnpm gbp:locations lists them)
  gbpLocations: jsonb('gbp_locations').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  analyticsSyncedAt: timestamp('analytics_synced_at', { withTimezone: true }),
  analyticsError: text('analytics_error'),
  // ad accounts
  googleAdsCustomer: text('google_ads_customer'),
  metaAdAccount: text('meta_ad_account'),
  tiktokAdvertiserId: text('tiktok_advertiser_id'),
  adsSyncedAt: timestamp('ads_synced_at', { withTimezone: true }),
  adsError: text('ads_error'),
  driveFolderId: text('drive_folder_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const memberRole = pgEnum('member_role', ['approver', 'viewer'])

// client logins: which client accounts a person can see in the portal
export const clientMembers = pgTable('client_members', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: memberRole('role').notNull().default('approver'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.userId] })])

// ───────────────────────────────────────────── pipeline: prospect → pitched → onboarding → active, and lost
export const dealStage = pgEnum('deal_stage', ['prospect', 'pitched', 'onboarding', 'active', 'lost'])
export const dealTier = pgEnum('deal_tier', ['low', 'mid', 'high'])

export const pipelineDeals = pgTable('pipeline_deals', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  website: text('website'),
  contactName: text('contact_name'),
  contactEmail: text('contact_email'),
  services: text('services').array().notNull().default(sql`'{}'::text[]`), // 'seo' | 'marketing'
  tier: dealTier('tier'),
  stage: dealStage('stage').notNull().default('prospect'),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  pitchedOn: date('pitched_on'),
  signedOn: date('signed_on'),
  onboardedOn: date('onboarded_on'),
  lostOn: date('lost_on'),
  lostReason: text('lost_reason'),
  notes: text('notes'),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('pipeline_deals_client').on(t.clientId).where(sql`${t.clientId} is not null`), index('pipeline_deals_stage').on(t.stage)])

// ───────────────────────────────────────────── onboarding steps (team and client), shown while a deal is "onboarding"
export const stepOwner = pgEnum('step_owner', ['team', 'client'])

export const onboardingSteps = pgTable('onboarding_steps', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  section: text('section').notNull().default('Getting started'),
  title: text('title').notNull(),
  details: text('details'),
  owner: stepOwner('owner').notNull().default('team'),
  assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  due: date('due'),
  sort: integer('sort').notNull().default(0),
  kind: text('kind'), // 'questionnaire' = the onboarding questionnaire (done when the client sends it); null = an ordinary step
  answer: text('answer'),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  // access steps: the client ticks one when they've given access (client_done_at); it's done (done_at) only once the
  // team has checked the connection. team_note says why it didn't work when the team sends it back
  clientDoneAt: timestamp('client_done_at', { withTimezone: true }),
  clientDoneBy: text('client_done_by').references(() => users.id, { onDelete: 'set null' }),
  teamNote: text('team_note'),
  doneAt: timestamp('done_at', { withTimezone: true }),
  doneBy: text('done_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('onboarding_steps_client').on(t.clientId, t.sort)])

// the onboarding questionnaire's answers, one row per client (questions: src/lib/questionnaire.ts)
export const clientQuestionnaires = pgTable('client_questionnaires', {
  clientId: uuid('client_id').primaryKey().references(() => clients.id, { onDelete: 'cascade' }),
  website: boolean('website').notNull().default(false), // include the website questions (only when we build their site)
  answers: jsonb('answers').$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  submittedBy: text('submitted_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
})

// ───────────────────────────────────────────── deliverables (SEO and Marketing)
// an article as the editor saves it (Tiptap / ProseMirror JSON). Checked and cleaned by src/lib/article.ts before it's stored.
export type ArticleMark = { type: string; attrs?: Record<string, unknown> }
export type ArticleNode = { type: string; attrs?: Record<string, unknown>; content?: ArticleNode[]; marks?: ArticleMark[]; text?: string }
export type ArticleDoc = { type: 'doc'; content: ArticleNode[]; md?: string } // md: fingerprint of the Markdown in `content` it was saved with

// status only changes through src/lib/workflow.ts, which enforces the QA order its workflow sets (SEO: writer → QA1 → QA2 → Final QA → client; marketing: writer → Diego → client)
export const contentItems = pgTable('content_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('planned'),
  period: date('period'), // first of the month it's planned for; null = backlog
  slot: integer('slot'), // GBP post #1-4
  keyword: text('keyword'),
  intent: text('intent'), // search intent for the writer's prompt: informational, commercial, transactional, navigational
  title: text('title'),
  h1: text('h1'), // the page's H1 headline, kept apart from the article (the Docs import and the connector take it off the top)
  category: text('category'),
  body: text('body'), // GBP post copy, or the brief for the writer
  cta: text('cta'),
  content: text('content'), // the full article in Markdown (made from contentJson when the editor saves; the AI check and word counts read it)
  contentJson: jsonb('content_json').$type<ArticleDoc>(), // the article as the editor saves it; null = older Markdown-only article
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  urlSlug: text('url_slug'),
  linkedUrl: text('linked_url'), // the page a GBP post points to
  docUrl: text('doc_url'),
  liveUrl: text('live_url'),
  refreshStatus: text('refresh_status'),
  indexStatus: text('index_status').notNull().default('unknown'),
  publishDate: date('publish_date'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  // the route it takes (SEO deliverables; marketing has none yet). It stays on the version it started on, and step_id
  // always matches status: a database trigger (migration 0015) sets both, so every writer (hub, imports, jobs) agrees.
  workflowId: uuid('workflow_id').references(() => workflows.id, { onDelete: 'set null' }),
  workflowVersion: integer('workflow_version'),
  stepId: uuid('step_id').references(() => workflowSteps.id, { onDelete: 'set null' }),
  // the Claude API writer (src/lib/aiWriter.ts): a planned keyword the team approved for writing, and how far it got
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  approvedBy: text('approved_by').references(() => users.id, { onDelete: 'set null' }), // the article is saved as this person
  aiStatus: text('ai_status'), // null (not approved) | queued | writing | written | flagged | failed
  aiNote: text('ai_note'), // why it was flagged or failed, for the team
  aiForce: boolean('ai_force').notNull().default(false), // "Write anyway": the team overrode a cannibalization flag
  importKey: text('import_key'), // where the Google Sheets import found it, so a re-run updates instead of duplicating
  importedAt: timestamp('imported_at', { withTimezone: true }), // last time the sheets sync wrote it; updatedAt after this = edited in the hub
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('content_items_client').on(t.clientId, t.status), index('content_items_status').on(t.status), index('content_items_period').on(t.clientId, t.period),
  uniqueIndex('content_items_import').on(t.clientId, t.importKey).where(sql`${t.importKey} is not null`),
  index('content_items_ai').on(t.aiStatus).where(sql`${t.aiStatus} is not null`)])

// each time the Claude API writer worked on a keyword: what it used and cost, for the daily spending cap (AI_WRITER_DAILY_USD)
export const aiRuns = pgTable('ai_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  byUser: text('by_user').references(() => users.id, { onDelete: 'set null' }), // who approved it
  outcome: text('outcome').notNull().default('running'), // running | written | flagged | failed
  model: text('model'),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  webSearches: integer('web_searches').notNull().default(0),
  costUsd: numeric('cost_usd', { precision: 10, scale: 4 }).notNull().default('0'),
  note: text('note'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
}, (t) => [index('ai_runs_started').on(t.startedAt), index('ai_runs_item').on(t.itemId)])

// each press of Automations → "Run Claude now": the Claude Code routine fired on the agency's Claude account, which works
// through the writing queue with the connector (src/lib/routine.ts, docs/claude-routine.md). The token is never stored.
export const routineRuns = pgTable('routine_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  byUser: text('by_user').references(() => users.id, { onDelete: 'set null' }),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }), // null = every client
  max: integer('max').notNull(),
  sent: text('sent').notNull(), // the text passed to the routine
  sessionUrl: text('session_url'),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('routine_runs_created').on(t.createdAt)])

// The agency's Claude skills, kept in the hub (Agency Hub → Claude skills, super admins only) and sent to the Claude API
// account the hub uses, which needs its own copy to run them. `use` = what the hub uses it for ('writing': the Claude API
// writer, src/lib/aiWriter.ts); one skill per use. `currentVersionId` = the version the hub uses (going back = an older one).
export const aiSkills = pgTable('ai_skills', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  anthropicId: text('anthropic_id').unique(), // skill_… once it's on the Claude API
  use: text('use').unique(),
  currentVersionId: uuid('current_version_id'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type SkillFile = { path: string; size: number; b64: string }
// each upload of a skill's folder. `files` is null for a version that only exists on the Claude API (linked from the Console).
export const aiSkillVersions = pgTable('ai_skill_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  skillId: uuid('skill_id').notNull().references(() => aiSkills.id, { onDelete: 'cascade' }),
  number: integer('number').notNull(),
  description: text('description'), // from SKILL.md's frontmatter
  files: jsonb('files').$type<SkillFile[]>(),
  fileCount: integer('file_count').notNull().default(0),
  bytes: integer('bytes').notNull().default(0),
  sha256: text('sha256'),
  anthropicVersion: text('anthropic_version'), // the Claude API's id for this version, once sent
  syncError: text('sync_error'), // why sending it to the Claude API failed (the API's own message)
  uploadedBy: text('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('ai_skill_versions_number').on(t.skillId, t.number)])

// what each QA reviewer ticks, per content type and QA step: 'qa1', 'qa2' (SEO), 'marketing' (Diego). Every box must be
// ticked to pass. Super admins edit them in Agency Hub → Workflows.
export const qaChecklists = pgTable('qa_checklists', {
  kind: text('kind').notNull(),
  stage: text('stage').notNull(),
  items: text('items').array().notNull(),
}, (t) => [primaryKey({ columns: [t.kind, t.stage] })])

// ───────────────────────────────────────────── workflows (docs/SEO-SOP-SPEC.md section 6; src/lib/flow.ts reads them)
// The route a deliverable takes: steps, each with an owner and the statuses an item shows while it's there, and the moves
// between them (pass, fail, client changes). Steps and moves belong to a version; a deliverable finishes on the version it
// started on. Owners and checklists are settings, changed in place on the live version (Agency Hub → Workflows); changing
// the steps themselves will make a new version (the workflow builder, stage 5).
export const workflows = pgTable('workflows', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(), // 'content', 'refresh', 'gbp'
  name: text('name').notNull(),
  description: text('description'),
  kinds: text('kinds').array().notNull().default(sql`'{}'::text[]`), // the deliverable types that start on it
  liveVersion: integer('live_version').notNull().default(1),
  position: integer('position').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const workflowVersions = pgTable('workflow_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  workflowId: uuid('workflow_id').notNull().references(() => workflows.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  status: text('status').notNull().default('live'), // 'draft' | 'live' | 'retired'; every published version is kept
  note: text('note'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('workflow_versions_number').on(t.workflowId, t.version)])

// who acts at a step: the deliverable's editors (page access), anyone with QA: Sign off except the writer, named people
// (who need QA: Sign off too), the client's approvers, or whoever has Publishing: Edit
export type StepOwner = { rule: 'editors' | 'signoff_not_author' | 'users' | 'client' | 'publishers'; users?: string[] }

export const workflowSteps = pgTable('workflow_steps', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').notNull().references(() => workflowVersions.id, { onDelete: 'cascade' }),
  key: text('key').notNull(), // the same in every version: plan, produce, qa1, qa2, final_qa, client, ship, live
  position: integer('position').notNull(),
  lane: text('lane').notNull(), // the spec's board column: trigger, produce, qa0, qa1, qa2, final_qa, client_approval, ship, qa3, close
  label: text('label').notNull(),
  description: text('description'),
  stepType: text('step_type').notNull(), // work | review | client | ship | done
  statuses: text('statuses').array().notNull(), // the item's status while it's here; the first is the one it arrives with
  owner: jsonb('owner').$type<StepOwner>().notNull(),
  checklist: boolean('checklist').notNull().default(false), // review steps: the type's checklist for this step, all ticked to pass
  optional: boolean('optional').notNull().default(false), // the client step: skipped when the client doesn't approve this work
}, (t) => [uniqueIndex('workflow_steps_key').on(t.versionId, t.key)])

export const workflowTransitions = pgTable('workflow_transitions', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').notNull().references(() => workflowVersions.id, { onDelete: 'cascade' }),
  fromStep: uuid('from_step').notNull().references(() => workflowSteps.id, { onDelete: 'cascade' }),
  toStep: uuid('to_step').notNull().references(() => workflowSteps.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // 'pass' | 'fail' (QA sends it back) | 'client_changes'
  status: text('status'), // the status it lands with, when not the step's first: qa_failed, changes_requested
  label: text('label').notNull(),
}, (t) => [index('workflow_transitions_from').on(t.fromStep)])

// a deliverable's History, besides status moves, QA reviews and client decisions (they have their own tables): added,
// edited (which fields), notes, images, files, the live URL. Team only, never shown in the portal. src/lib/events.ts writes it.
export const itemEvents = pgTable('item_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // created | edited | note | image_added | image_removed | file_added | file_removed | live_url | workflow
  // | ai_approved | ai_flagged | ai_failed (the Claude API writer, src/lib/aiWriter.ts)
  byUser: text('by_user').references(() => users.id, { onDelete: 'set null' }),
  byName: text('by_name'), // when no person did it: 'Google Sheets import', 'Google Docs import'
  via: text('via'), // the app someone used: the hub's connector ('Claude', 'Grok') or the API writer ('Claude API'); null = in the hub itself
  fields: text('fields').array(), // edited: the fields that changed, by their labels
  note: text('note'), // a team note, or the detail (a file name, an address, a date)
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('item_events_item').on(t.itemId, t.createdAt)])

// every internal QA pass or fail, kept forever
export const qaReviews = pgTable('qa_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  reviewerId: text('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
  stage: text('stage').notNull(), // the step's key: 'qa1', 'qa2', 'final_qa' (SEO workflows), or 'marketing' (Diego)
  passed: boolean('passed').notNull(),
  checklist: jsonb('checklist').$type<Record<string, boolean>>().notNull().default(sql`'{}'::jsonb`),
  comment: text('comment'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('qa_reviews_item').on(t.itemId)])

// the AI check: the article compared with the client's strategy. Team only, never shown in the portal.
export const aiReviews = pgTable('ai_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  verdict: text('verdict').notNull(), // 'verified' | 'issues'
  notes: jsonb('notes').$type<{ level: 'fix' | 'check'; note: string }[]>().notNull().default(sql`'[]'::jsonb`),
  contentHash: text('content_hash').notNull(), // what was checked, so the nightly run skips unchanged work
  model: text('model').notNull(),
  requestedBy: text('requested_by').references(() => users.id, { onDelete: 'set null' }), // null = automatic, when it was sent to QA1
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('ai_reviews_item').on(t.itemId, t.createdAt)])

// every client decision (or one the team recorded for them), kept forever
export const approvals = pgTable('approvals', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  decision: text('decision').notNull(), // 'approved' | 'changes_requested'
  comment: text('comment'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('approvals_item').on(t.itemId)])

export const comments = pgTable('comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  author: text('author'),
  body: text('body').notNull(),
  internal: boolean('internal').notNull().default(false), // true = team only
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('comments_item').on(t.itemId)])

// status history; the newest row of your own (within 10 minutes) can be undone
export const statusLog = pgTable('status_log', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  fromPublishedAt: timestamp('from_published_at', { withTimezone: true }),
  fromPublishDate: date('from_publish_date'),
  fromLiveUrl: text('from_live_url'),
  byUser: text('by_user').references(() => users.id, { onDelete: 'set null' }),
  via: text('via'), // 'team' (by hand), a review step's key ('qa1', 'qa2', 'final_qa', 'marketing'), 'review' (client), 'sheets', 'app:Claude' (the connector)
  undone: boolean('undone').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('status_log_item').on(t.itemId, t.id)])

// ───────────────────────────────────────────── team task board
export const taskStatus = pgEnum('task_status', ['todo', 'doing', 'done'])

export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  notes: text('notes'),
  status: taskStatus('status').notNull().default('todo'),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
  itemId: uuid('item_id').references(() => contentItems.id, { onDelete: 'set null' }),
  assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  due: date('due'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  doneAt: timestamp('done_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('tasks_status').on(t.status), index('tasks_client').on(t.clientId)])

// ───────────────────────────────────────────── each client's SEO strategy: sections, saved versions and comments
export const strategySections = pgTable('strategy_sections', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  title: text('title').notNull(),
  body: text('body').notNull().default(''), // Markdown
  clientVisible: boolean('client_visible').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('strategy_sections_client').on(t.clientId, t.position)])

// the short version of a client's strategy the AI check reads (made by the "AI checker" button). Team only.
export const strategyBriefs = pgTable('strategy_briefs', {
  clientId: uuid('client_id').primaryKey().references(() => clients.id, { onDelete: 'cascade' }),
  body: text('body').notNull(), // Markdown
  sourceHash: text('source_hash').notNull(), // the strategy it was made from, to tell when it's out of date
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }), // null = made automatically
  editedByHand: boolean('edited_by_hand').notNull().default(false),
})

export const strategyRevisions = pgTable('strategy_revisions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  sectionId: uuid('section_id').notNull().references(() => strategySections.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
  savedBy: text('saved_by').references(() => users.id, { onDelete: 'set null' }),
})

export const strategyComments = pgTable('strategy_comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  sectionId: uuid('section_id').notNull().references(() => strategySections.id, { onDelete: 'cascade' }),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
  authorName: text('author_name'),
  fromTeam: boolean('from_team').notNull().default(false),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: text('resolved_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [index('strategy_comments_section').on(t.sectionId)])

// a client's strategy going through its workflow (writer → QA1 → QA2 → Final QA → client → locked). One row per version
// ("round"). Sending it on saves the sections as they were in `sections`: QA and the client read that copy, and the
// sections can only be changed while the round is with the writer. The portal shows the round waiting for the client, or
// else the last locked one. src/lib/docflow.ts moves it; workflow_log records every move.
export type StrategySnapshot = { id: string; title: string; body: string; clientVisible: boolean }[]
export const strategyRounds = pgTable('strategy_rounds', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  round: integer('round').notNull(),
  status: text('status').notNull().default('drafting'), // the same status names as deliverables: drafting, peer_qa, … approved
  workflowId: uuid('workflow_id').references(() => workflows.id, { onDelete: 'set null' }),
  workflowVersion: integer('workflow_version'),
  sections: jsonb('sections').$type<StrategySnapshot>().notNull().default(sql`'[]'::jsonb`),
  submittedBy: text('submitted_by').references(() => users.id, { onDelete: 'set null' }), // the writer, for "anyone except the writer"
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }), // the client approved it
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('strategy_rounds_client').on(t.clientId, t.round)])

// the monthly SEO report: that month's numbers (saved when the report is started or refreshed, so QA checks exactly what
// the client will see) and the team's writing, through its workflow (writer → QA1 → QA2 → Final QA → the portal).
// The numbers come from seo_monthly and gbp_daily (src/lib/reportData.ts); each month has the one before to compare.
export type GbpTotals = { views: number; calls: number; directions: number; websiteClicks: number; bookings: number; searchMobile: number; searchDesktop: number; mapsMobile: number; mapsDesktop: number; days: number }
export type ReportFigures = {
  month?: string; madeAt?: string
  ga4?: Ga4Month; ga4Prev?: Ga4Month
  gsc?: GscMonth; gscPrev?: GscMonth
  gscHistory?: { month: string; queries: number; bands: GscBands }[] // up to 12 months, oldest first, ending with this one
  gbp?: GbpTotals; gbpPrev?: GbpTotals
  gbpKeywords?: GbpKeyword[]
  // each location on its own, for clients with more than one (the totals above are all of them together)
  gbpLocations?: { location: string; name: string; gbp: GbpTotals; gbpPrev?: GbpTotals; keywords?: GbpKeyword[] }[]
  live?: { kind: string; name: string; url: string | null }[]
}
// what the team writes on a report besides the overview (seo_reports.commentary): a note under each section and the next
// steps, all Markdown
export const REPORT_NOTES = ['gsc', 'ga4', 'gbp', 'next'] as const
export type ReportNotes = Partial<Record<(typeof REPORT_NOTES)[number], string>>
export const seoReports = pgTable('seo_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(), // the first of the month it reports on
  status: text('status').notNull().default('drafting'), // drafting, qa_failed, peer_qa, internal_qa, final_qa, published
  workflowId: uuid('workflow_id').references(() => workflows.id, { onDelete: 'set null' }),
  workflowVersion: integer('workflow_version'),
  commentary: text('commentary').notNull().default(''), // Markdown: the overview at the top
  notes: jsonb('notes').$type<ReportNotes>().notNull().default(sql`'{}'::jsonb`), // Markdown: under each section, and the next steps
  figures: jsonb('figures').$type<ReportFigures>().notNull().default(sql`'{}'::jsonb`),
  figuresAt: timestamp('figures_at', { withTimezone: true }),
  submittedBy: text('submitted_by').references(() => users.id, { onDelete: 'set null' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  publishedAt: timestamp('published_at', { withTimezone: true }), // in the portal
  sentAt: timestamp('sent_at', { withTimezone: true }), // the team emailed the client the link
  sentBy: text('sent_by').references(() => users.id, { onDelete: 'set null' }),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [uniqueIndex('seo_reports_client_month').on(t.clientId, t.month)])

// every move of a strategy round or monthly report (status changes and QA decisions with their notes): their History.
// Team only.
export const workflowLog = pgTable('workflow_log', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  subject: text('subject').notNull(), // 'strategy' (a strategy_rounds row) | 'report' (a seo_reports row)
  subjectId: uuid('subject_id').notNull(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  step: text('step'), // a QA decision: the review step's key (qa1, qa2, final_qa); 'client' for the client's answer
  passed: boolean('passed'),
  checklist: jsonb('checklist').$type<Record<string, boolean>>(),
  note: text('note'),
  byUser: text('by_user').references(() => users.id, { onDelete: 'set null' }),
  byName: text('by_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('workflow_log_subject').on(t.subject, t.subjectId, t.createdAt)])

// ───────────────────────────────────────────── numbers pulled by the nightly syncs
export const analyticsDaily = pgTable('analytics_daily', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  clicks: integer('clicks'), // Search Console
  impressions: integer('impressions'),
  position: numeric('position', { mode: 'number' }),
  organicSessions: integer('organic_sessions'), // GA4
  organicKeyEvents: numeric('organic_key_events', { mode: 'number' }),
}, (t) => [primaryKey({ columns: [t.clientId, t.day] })])

// the monthly SEO report's numbers, pulled each night for this month and last month (src/jobs/seoMonth.ts): one row per
// client, month and source. 'ga4' = Ga4Month, 'gsc' = GscMonth, 'gbp' = { keywords: GbpKeyword[] }
export type Ga4Channel = { name: string; sessions: number; users: number; newUsers: number; engaged: number; engagementSec: number; views: number; keyEvents: number }
export type Ga4Month = {
  days: number // days of the month the numbers cover (the month so far, while it's running)
  totals: { sessions: number; users: number; newUsers: number; views: number; engaged: number; engagementSec: number; events: number; keyEvents: number }
  channels: Ga4Channel[] // by session, largest first
  devices: { name: string; sessions: number; users: number }[]
  pages: { page: string; sessions: number; views: number; engaged: number; engagementSec: number; keyEvents: number }[] // top landing pages
  events: { name: string; count: number; users: number }[] // key events (the ones marked as key events in GA4)
  ai: { source: string; sessions: number; engaged: number; engagementSec: number; keyEvents: number }[] // visits from AI assistants
}
export const GSC_BANDS = ['1-3', '4-10', '11-20', '21-50', '51-100'] as const
export type GscBands = Record<(typeof GSC_BANDS)[number], number>
export type GscNumbers = { clicks: number; impressions: number; position: number | null }
export type GscMonth = {
  days: number
  totals: GscNumbers
  queries: number // keywords Google showed the site for at least 10 times in the month (MIN_SHOWN in src/jobs/seoMonth.ts)
  bands: GscBands // those keywords by their average position
  topQueries: (GscNumbers & { query: string })[]
  topPages: (GscNumbers & { page: string; topQuery: string | null })[]
}
export type GbpKeyword = { keyword: string; impressions: number; under?: number } // under: Google only says "fewer than this"
// a month of Business Profile keywords (seo_monthly, source gbp): every location together, and each location's own (when it has more than one)
export type GbpMonth = { keywords: GbpKeyword[]; locations?: Record<string, GbpKeyword[]> }
// a month's AI citations (seo_monthly, source ai; src/jobs/aiCitations.ts): how often ChatGPT and Google's AI Overviews cite the site as a
// source (DataForSEO LLM Mentions, US English, a snapshot taken when the job ran)
export type AiMonth = { domain: string; citations: number; aiSearchVolume: number; platforms: { chatGpt: number; google: number }; checkedAt: string }
export const seoMonthly = pgTable('seo_monthly', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  source: text('source').notNull(), // 'ga4' | 'gsc' | 'gbp' | 'ai'
  data: jsonb('data').$type<Ga4Month | GscMonth | { keywords: GbpKeyword[] } | AiMonth>().notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.month, t.source] })])

// Search Console numbers per page (latest pull), matched to deliverables by their live URL
export const pageMetrics = pgTable('page_metrics', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  pageKey: text('page_key').notNull(), // the URL without https://, www. or a trailing slash, lower case
  page: text('page').notNull(),
  clicks: integer('clicks').notNull().default(0),
  impressions: integer('impressions').notNull().default(0),
  position: numeric('position', { mode: 'number' }),
  periodStart: date('period_start'),
  periodEnd: date('period_end'),
}, (t) => [primaryKey({ columns: [t.clientId, t.pageKey] })])

// Google Business Profile numbers per location per day (Business Profile Performance API)
export const gbpDaily = pgTable('gbp_daily', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  location: text('location').notNull(), // 'locations/456'
  day: date('day').notNull(),
  searchViews: integer('search_views').notNull().default(0), // profile shown in Google Search (desktop + mobile)
  mapsViews: integer('maps_views').notNull().default(0), // profile shown in Google Maps
  searchMobile: integer('search_mobile').notNull().default(0), // the phone part of each (the rest is computers)
  mapsMobile: integer('maps_mobile').notNull().default(0),
  calls: integer('calls').notNull().default(0),
  directions: integer('directions').notNull().default(0),
  websiteClicks: integer('website_clicks').notNull().default(0),
  bookings: integer('bookings').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clientId, t.location, t.day] })])

// each linked Business Profile location as of the last pull: name, address, rating and review count
export const gbpLocationsCurrent = pgTable('gbp_locations_current', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  location: text('location').notNull(),
  title: text('title'),
  address: text('address'),
  rating: numeric('rating', { mode: 'number' }),
  reviewCount: integer('review_count'),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.location] })])

export const adPlatform = pgEnum('ad_platform', ['google', 'meta', 'tiktok'])

export const adMetricsDaily = pgTable('ad_metrics_daily', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  platform: adPlatform('platform').notNull(),
  day: date('day').notNull(),
  spend: numeric('spend', { mode: 'number' }).notNull().default(0),
  impressions: integer('impressions').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
  conversions: numeric('conversions', { mode: 'number' }).notNull().default(0),
  conversionValue: numeric('conversion_value', { mode: 'number' }).notNull().default(0),
  activeAds: integer('active_ads').notNull().default(0),
  landingPageViews: integer('landing_page_views').notNull().default(0),
  calls: numeric('calls', { mode: 'number' }).notNull().default(0),
  currency: text('currency').notNull().default('CAD'),
}, (t) => [primaryKey({ columns: [t.clientId, t.platform, t.day] })])

// ads running now, with their last-28-day numbers; replaced on every sync (the Marketing Hub's Ads tab)
export type RunningAd = { id?: string; name: string; line2?: string; campaign?: string; thumb?: string; url?: string; spend: number; impressions: number; clicks: number; ctr?: number; cpc?: number; conversions: number; value?: number; lpv?: number }
export const adsCurrent = pgTable('ads_current', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  platform: adPlatform('platform').notNull(),
  data: jsonb('data').$type<{ ads: RunningAd[] }>().notNull().default(sql`'{"ads":[]}'::jsonb`),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.platform] })])

// the monthly marketing report numbers per source (meta, google, tiktok, ga4), written by the sync
export type ReportData = {
  kpis?: Record<string, number | null>
  ads?: Record<string, string | number | null>[]
  channels?: [string, number][]
  campaigns?: Record<string, string | number | null>[]
  daily?: Record<string, [string, number][]> // ga4: total_users, sessions, key_events per day
}
export const reportMonthly = pgTable('report_monthly', {
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  source: text('source').notNull(), // 'meta' | 'google' | 'tiktok' | 'ga4'
  data: jsonb('data').$type<ReportData>().notNull().default(sql`'{}'::jsonb`),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.month, t.source] })])

// ───────────────────────────────────────────── lead tracker (Marketing Hub). One row per lead: a website form, a Meta lead ad,
// a Google lead form, a phone call, or added by hand
export const leads = pgTable('leads', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  name: text('name'),
  email: text('email'),
  phone: text('phone'),
  message: text('message'),
  fields: jsonb('fields').$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`), // anything else the form asked
  source: text('source').notNull().default('website'), // website | meta | google | tiktok | call | other
  campaign: text('campaign'),
  adName: text('ad_name'),
  status: text('status').notNull().default('new'), // new | contacted | booked | won | lost | spam
  spamGuess: boolean('spam_guess').notNull().default(false), // the intake thinks it's spam; the team confirms
  notes: text('notes'), // team only
  externalId: text('external_id'), // Meta leadgen id, Google lead id or import hash, so nothing is added twice
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('leads_client_time').on(t.clientId, t.receivedAt), uniqueIndex('leads_external').on(t.clientId, t.externalId).where(sql`${t.externalId} is not null`)])

// ───────────────────────────────────────────── stored files (images and attachments). The bytes live in file storage
// (the server's disk under UPLOADS_DIR, or S3: src/lib/storage.ts) at storage_key; this table is the database's record of them.
export type FilePurpose = 'library' | 'library_preview' | 'attachment' | 'doc_image' | 'logo'
export const files = pgTable('files', {
  id: uuid('id').primaryKey().defaultRandom(),
  storageKey: text('storage_key').notNull().unique(), // e.g. library/<clientId>/<uuid>.webp, the same on disk and in S3
  purpose: text('purpose').$type<FilePurpose>().notNull(),
  contentType: text('content_type').notNull(),
  sizeBytes: integer('size_bytes'),
  sha256: text('sha256'),
  originalName: text('original_name'),
  clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
  uploadedBy: text('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('files_client').on(t.clientId, t.purpose)])

// files attached to a deliverable (a PDF, a spreadsheet, a design). Team only unless client_visible.
export const contentAttachments = pgTable('content_attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  fileId: uuid('file_id').notNull().references(() => files.id, { onDelete: 'cascade' }),
  clientVisible: boolean('client_visible').notNull().default(false),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('content_attachments_item').on(t.itemId, t.createdAt), uniqueIndex('content_attachments_file').on(t.fileId)])

// ───────────────────────────────────────────── each client's image library (stored under library/<clientId>/, see src/lib/library.ts)
export const libraryImages = pgTable('library_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(), // <uuid>.webp (or .gif), in library/<clientId>/
  previewName: text('preview_name').notNull(), // <uuid>-preview.jpg, about 600px
  fileId: uuid('file_id').references(() => files.id, { onDelete: 'set null' }), // the stored photo
  previewFileId: uuid('preview_file_id').references(() => files.id, { onDelete: 'set null' }), // the stored preview
  originalName: text('original_name'),
  width: integer('width'),
  height: integer('height'),
  sizeBytes: integer('size_bytes'),
  altText: text('alt_text'),
  description: text('description'),
  fromClient: boolean('from_client').notNull().default(false), // a client uploaded it in the portal
  uploadedBy: text('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  archivedAt: timestamp('archived_at', { withTimezone: true }), // deleted (the file is kept)
  contentSha256: text('content_sha256'), // sha256 of the file as it came in (before it was shrunk), to spot an exact copy
  sourceRef: text('source_ref'), // where an imported photo came from ('drive:<md5 or file id>'), so it's imported once (src/lib/driveImport.ts)
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('library_images_client').on(t.clientId, t.createdAt),
  uniqueIndex('library_images_source').on(t.clientId, t.sourceRef).where(sql`${t.sourceRef} is not null`),
  index('library_images_sha').on(t.clientId, t.contentSha256)])

export const imageTags = pgTable('image_tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sort: integer('sort').notNull().default(0),
}, (t) => [uniqueIndex('image_tags_name').on(t.clientId, sql`lower(${t.name})`)])

export const libraryImageTags = pgTable('library_image_tags', {
  imageId: uuid('image_id').notNull().references(() => libraryImages.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => imageTags.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.imageId, t.tagId] }), index('library_image_tags_tag').on(t.tagId)])

// the library photos a deliverable uses
export const contentImages = pgTable('content_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
  imageId: uuid('image_id').notNull().references(() => libraryImages.id, { onDelete: 'cascade' }),
  altText: text('alt_text'), // alt text for this use
  featured: boolean('featured').notNull().default(false),
  sort: integer('sort').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('content_images_pair').on(t.itemId, t.imageId), index('content_images_image').on(t.imageId),
  uniqueIndex('content_images_featured').on(t.itemId).where(sql`${t.featured}`)])

// ───────────────────────────────────────────── the connector for Claude and Grok (src/lib/oauth.ts, src/lib/connector.ts, /mcp)
// Someone adds the hub as a custom connector in Claude or Grok, signs in on the hub's own page and allows it; the app then
// works as that person, with their page access. Codes, tokens and secrets are stored only as SHA-256 hashes.

// the apps that registered: by dynamic client registration (a random id) or a client ID metadata document (its https address)
export const oauthClients = pgTable('oauth_clients', {
  id: text('id').primaryKey(), // the client_id
  kind: text('kind').notNull(), // 'registered' | 'metadata'
  name: text('name'), // the name the app gave itself (shown only beside the name the hub works out)
  app: text('app').notNull(), // 'Claude', 'Grok', or the host it sends people back to: from its redirect addresses, never its own name
  redirectUris: text('redirect_uris').array().notNull(),
  authMethod: text('auth_method').notNull().default('none'), // none | client_secret_post | client_secret_basic
  secretHash: text('secret_hash'),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }), // metadata documents are read again after a day
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
})

// one-time codes from the "Allow" page, swapped for tokens within 5 minutes (PKCE)
export const oauthCodes = pgTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  clientId: text('client_id').notNull().references(() => oauthClients.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  scope: text('scope').notNull(),
  resource: text('resource').notNull(),
  sessionVersion: integer('session_version').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  connectionId: uuid('connection_id').references(() => appConnections.id, { onDelete: 'set null' }), // a second use cuts it off
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// each person's connection from an app: short access tokens, refresh tokens that change at every use
export const appConnections = pgTable('app_connections', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: text('client_id').notNull().references(() => oauthClients.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  app: text('app').notNull(),
  scope: text('scope').notNull(),
  resource: text('resource').notNull(),
  sessionVersion: integer('session_version').notNull(), // "Sign out everywhere" and password resets (users.session_version + 1) end it too
  accessHash: text('access_hash').notNull(),
  accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }).notNull(),
  refreshHash: text('refresh_hash').notNull(),
  refreshExpiresAt: timestamp('refresh_expires_at', { withTimezone: true }).notNull(),
  prevRefreshHash: text('prev_refresh_hash'), // the one it replaced: using that again ends the connection
  rotatedAt: timestamp('rotated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: text('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  revokeReason: text('revoke_reason'),
}, (t) => [uniqueIndex('app_connections_access').on(t.accessHash), uniqueIndex('app_connections_refresh').on(t.refreshHash),
  index('app_connections_prev').on(t.prevRefreshHash), index('app_connections_user').on(t.userId)])


// the nightly data pull the hub starts itself (src/lib/nightly.ts, NIGHTLY=on): one row per night. The unique day means
// only one copy of the hub runs it, even while two are up during a redeploy, and a restart doesn't run it twice.
export const jobRuns = pgTable('job_runs', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  job: text('job').notNull(), // 'nightly'
  day: date('day').notNull(), // the night it's for (Toronto date)
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  ok: boolean('ok'), // null while it runs
  note: text('note'), // the job's last lines: how many clients, how many with errors
}, (t) => [uniqueIndex('job_runs_job_day').on(t.job, t.day)])
