CREATE TABLE "seo_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"status" text DEFAULT 'drafting' NOT NULL,
	"workflow_id" uuid,
	"workflow_version" integer,
	"commentary" text DEFAULT '' NOT NULL,
	"figures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"figures_at" timestamp with time zone,
	"submitted_by" text,
	"submitted_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"sent_by" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "strategy_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"status" text DEFAULT 'drafting' NOT NULL,
	"workflow_id" uuid,
	"workflow_version" integer,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"submitted_by" text,
	"submitted_at" timestamp with time zone,
	"locked_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_log" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "workflow_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"subject" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"step" text,
	"passed" boolean,
	"checklist" jsonb,
	"note" text,
	"by_user" text,
	"by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD CONSTRAINT "seo_reports_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_rounds" ADD CONSTRAINT "strategy_rounds_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_rounds" ADD CONSTRAINT "strategy_rounds_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_rounds" ADD CONSTRAINT "strategy_rounds_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_rounds" ADD CONSTRAINT "strategy_rounds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_log" ADD CONSTRAINT "workflow_log_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_log" ADD CONSTRAINT "workflow_log_by_user_users_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "seo_reports_client_month" ON "seo_reports" USING btree ("client_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "strategy_rounds_client" ON "strategy_rounds" USING btree ("client_id","round");--> statement-breakpoint
CREATE INDEX "workflow_log_subject" ON "workflow_log" USING btree ("subject","subject_id","created_at");
--> statement-breakpoint
-- Hand-written from here (stage 3 of docs/SEO-SOP-SPEC.md): two more workflows, with fixed ids like 0015's.
-- Strategy: writer → QA1 (Mercy) → QA2 → Final QA → the client → locked. Monthly SEO report: writer → QA1 (Darcy) →
-- QA2 → Final QA → the portal. QA2 and Final QA start with the same people as on Content creation. Strategies written
-- before this count as approved (locked as they are), so client portals keep showing them. Team members who can edit
-- strategies can edit monthly reports; those who handle client approvals can view them.
INSERT INTO "workflows" ("id", "key", "name", "description", "kinds", "live_version", "position") VALUES ('00000000-0000-4000-a000-000000000004', 'strategy', 'Strategy', 'A client''s SEO strategy: written in the Strategy tab, checked three times, approved by the client, then locked.', '{strategy}'::text[], 1, 4);
--> statement-breakpoint
INSERT INTO "workflow_versions" ("id", "workflow_id", "version", "status", "note") VALUES ('00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a000-000000000004', 1, 'live', 'The SEO SOP (docs/SEO-SOP-SPEC.md), stage 3');
--> statement-breakpoint
INSERT INTO "workflow_steps" ("id", "version_id", "key", "position", "lane", "label", "description", "step_type", "statuses", "owner", "checklist", "optional") VALUES
  ('00000000-0000-4000-a002-000000004001', '00000000-0000-4000-a001-000000000004', 'produce', 1, 'produce', 'Writing', 'The strategy is built in the Strategy tab. A strategy sent back by QA or the client comes back here.', 'work', '{drafting,qa_failed,changes_requested}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000004002', '00000000-0000-4000-a001-000000000004', 'qa1', 2, 'qa1', 'QA1', 'Peer review of the competitors, keywords and content plan.', 'review', '{peer_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "username" = 'mercy' AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), true, false),
  ('00000000-0000-4000-a002-000000004003', '00000000-0000-4000-a001-000000000004', 'qa2', 3, 'qa2', 'QA2', 'Signs off the strategy.', 'review', '{internal_qa}'::text[], coalesce((SELECT "owner" FROM "workflow_steps" WHERE "id" = '00000000-0000-4000-a002-000000001004'), '{"rule":"signoff_not_author"}'::jsonb), true, false),
  ('00000000-0000-4000-a002-000000004004', '00000000-0000-4000-a001-000000000004', 'final_qa', 4, 'final_qa', 'Final QA', 'Approves it before the client sees it.', 'review', '{final_qa}'::text[], coalesce((SELECT "owner" FROM "workflow_steps" WHERE "id" = '00000000-0000-4000-a002-000000001005'), '{"rule":"signoff_not_author"}'::jsonb), false, false),
  ('00000000-0000-4000-a002-000000004005', '00000000-0000-4000-a001-000000000004', 'client', 5, 'client_approval', 'Client', 'The client approves it in their portal; their notes land on the Strategy tab.', 'client', '{client_review}'::text[], '{"rule":"client"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000004006', '00000000-0000-4000-a001-000000000004', 'locked', 6, 'close', 'Locked', 'Approved by the client. Changing it starts a new version.', 'done', '{approved}'::text[], '{"rule":"editors"}'::jsonb, false, false);
--> statement-breakpoint
INSERT INTO "workflow_transitions" ("id", "version_id", "from_step", "to_step", "kind", "status", "label") VALUES
  ('00000000-0000-4000-a003-000000004001', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004001', '00000000-0000-4000-a002-000000004002', 'pass', NULL, 'Send to QA1'),
  ('00000000-0000-4000-a003-000000004002', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004001', '00000000-0000-4000-a002-000000004005', 'client_changes', NULL, 'Send the revision to the client'),
  ('00000000-0000-4000-a003-000000004003', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004002', '00000000-0000-4000-a002-000000004003', 'pass', NULL, 'Pass to QA2'),
  ('00000000-0000-4000-a003-000000004004', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004002', '00000000-0000-4000-a002-000000004001', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000004005', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004003', '00000000-0000-4000-a002-000000004004', 'pass', NULL, 'Pass to Final QA'),
  ('00000000-0000-4000-a003-000000004006', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004003', '00000000-0000-4000-a002-000000004001', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000004007', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004004', '00000000-0000-4000-a002-000000004005', 'pass', NULL, 'Approve and send to the client'),
  ('00000000-0000-4000-a003-000000004008', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004004', '00000000-0000-4000-a002-000000004001', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000004009', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004005', '00000000-0000-4000-a002-000000004006', 'pass', NULL, 'Approve'),
  ('00000000-0000-4000-a003-000000004010', '00000000-0000-4000-a001-000000000004', '00000000-0000-4000-a002-000000004005', '00000000-0000-4000-a002-000000004001', 'client_changes', 'changes_requested', 'Ask for changes');
--> statement-breakpoint
INSERT INTO "workflows" ("id", "key", "name", "description", "kinds", "live_version", "position") VALUES ('00000000-0000-4000-a000-000000000005', 'report', 'Monthly report', 'The monthly SEO report: the month''s numbers with the team''s commentary, checked three times, then in the client''s portal.', '{report}'::text[], 1, 5);
--> statement-breakpoint
INSERT INTO "workflow_versions" ("id", "workflow_id", "version", "status", "note") VALUES ('00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a000-000000000005', 1, 'live', 'The SEO SOP (docs/SEO-SOP-SPEC.md), stage 3');
--> statement-breakpoint
INSERT INTO "workflow_steps" ("id", "version_id", "key", "position", "lane", "label", "description", "step_type", "statuses", "owner", "checklist", "optional") VALUES
  ('00000000-0000-4000-a002-000000005001', '00000000-0000-4000-a001-000000000005', 'produce', 1, 'produce', 'Writing', 'The months numbers are already in; the team adds the commentary. A report sent back by QA comes back here.', 'work', '{drafting,qa_failed}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000005002', '00000000-0000-4000-a001-000000000005', 'qa1', 2, 'qa1', 'QA1', 'A read-through.', 'review', '{peer_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "username" = 'darcy' AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), true, false),
  ('00000000-0000-4000-a002-000000005003', '00000000-0000-4000-a001-000000000005', 'qa2', 3, 'qa2', 'QA2', 'Reviews the report after QA1.', 'review', '{internal_qa}'::text[], coalesce((SELECT "owner" FROM "workflow_steps" WHERE "id" = '00000000-0000-4000-a002-000000001004'), '{"rule":"signoff_not_author"}'::jsonb), true, false),
  ('00000000-0000-4000-a002-000000005004', '00000000-0000-4000-a001-000000000005', 'final_qa', 4, 'final_qa', 'Final QA', 'Approves it before the client sees it.', 'review', '{final_qa}'::text[], coalesce((SELECT "owner" FROM "workflow_steps" WHERE "id" = '00000000-0000-4000-a002-000000001005'), '{"rule":"signoff_not_author"}'::jsonb), false, false),
  ('00000000-0000-4000-a002-000000005005', '00000000-0000-4000-a001-000000000005', 'live', 5, 'close', 'In the portal', 'The client can read it in their portal. The team emails them the link.', 'done', '{published}'::text[], '{"rule":"editors"}'::jsonb, false, false);
--> statement-breakpoint
INSERT INTO "workflow_transitions" ("id", "version_id", "from_step", "to_step", "kind", "status", "label") VALUES
  ('00000000-0000-4000-a003-000000005001', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005001', '00000000-0000-4000-a002-000000005002', 'pass', NULL, 'Send to QA1'),
  ('00000000-0000-4000-a003-000000005002', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005002', '00000000-0000-4000-a002-000000005003', 'pass', NULL, 'Pass to QA2'),
  ('00000000-0000-4000-a003-000000005003', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005002', '00000000-0000-4000-a002-000000005001', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000005004', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005003', '00000000-0000-4000-a002-000000005004', 'pass', NULL, 'Pass to Final QA'),
  ('00000000-0000-4000-a003-000000005005', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005003', '00000000-0000-4000-a002-000000005001', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000005006', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005004', '00000000-0000-4000-a002-000000005005', 'pass', NULL, 'Approve and put it in the portal'),
  ('00000000-0000-4000-a003-000000005007', '00000000-0000-4000-a001-000000000005', '00000000-0000-4000-a002-000000005004', '00000000-0000-4000-a002-000000005001', 'fail', 'qa_failed', 'Send back to the writer');
--> statement-breakpoint
INSERT INTO "qa_checklists" ("kind", "stage", "items") VALUES ('strategy', 'qa1', ARRAY['The competitors are the ones the client really competes with in search, not only the businesses they named', 'Every target keyword has search volume and fits the client’s services and service area', 'Keywords are grouped so each page has one topic and no two pages compete', 'The content plan covers the main services and locations, with monthly numbers that match what the client pays for', 'Facts about the client (services, locations, prices) match their onboarding answers']::text[]) ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "qa_checklists" ("kind", "stage", "items") VALUES ('strategy', 'qa2', ARRAY['The goals and how we will measure them are clear and realistic', 'Nothing promises results we can’t control, such as rankings by a date', 'Sections only the team should see are set to team only', 'Spelling, grammar and formatting are clean']::text[]) ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "qa_checklists" ("kind", "stage", "items") VALUES ('report', 'qa1', ARRAY['It’s the right client and the right month', 'Every number in the commentary matches the figures in the report', 'Wins and drops are explained in plain language', 'Next month’s plan is clear', 'Spelling, grammar and formatting are clean']::text[]) ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "qa_checklists" ("kind", "stage", "items") VALUES ('report', 'qa2', ARRAY['The commentary only claims wins the numbers show', 'Every drop has a reason and what we’re doing about it', 'The work that went live this month is mentioned', 'Nothing in it is meant for the team only']::text[]) ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "strategy_rounds" ("client_id", "round", "status", "workflow_id", "workflow_version", "sections", "locked_at")
SELECT "client_id", 1, 'approved', '00000000-0000-4000-a000-000000000004', 1,
  jsonb_agg(jsonb_build_object('id', "id", 'title', "title", 'body', "body", 'clientVisible', "client_visible") ORDER BY "position", "updated_at"), now()
FROM "strategy_sections" GROUP BY "client_id" HAVING bool_or(btrim("body") <> '');
--> statement-breakpoint
INSERT INTO "workflow_log" ("subject", "subject_id", "client_id", "to_status", "note", "by_name")
SELECT 'strategy', "id", "client_id", 'approved', 'Locked as it was when strategy QA started', 'Hub update' FROM "strategy_rounds";
--> statement-breakpoint
UPDATE "users" SET "page_access" = "page_access" || '{"reports":"edit"}'::jsonb WHERE "agency_role" = 'team' AND "page_access"->>'strategy' = 'edit';
--> statement-breakpoint
UPDATE "users" SET "page_access" = "page_access" || '{"reports":"view"}'::jsonb WHERE "agency_role" = 'team' AND NOT ("page_access" ? 'reports') AND "page_access"->>'approvals' = 'edit';
