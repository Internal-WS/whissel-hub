-- Hand-edited. Workflows stored as data (docs/SEO-SOP-SPEC.md section 6, stage 2): content creation, content refresh and
-- GBP posts, each writer → QA1 (a peer: anyone with QA sign-off except the writer) → QA2 → Final QA → client (when the
-- client approves SEO work) → published. Fixed ids, so every database has the same workflow rows (data:import relies on it).
-- QA2 and Final QA are owned by whoever had the old first and final reviewer ticks (Mark and Jaden); those ticks go.
-- Items already in "internal_qa" were waiting for Mark: that is QA2 now, so nothing moves. QA checklists become per step
-- (QA1 starts as a copy of the old list). A trigger keeps each deliverable's step in line with its status.
CREATE TABLE "item_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"type" text NOT NULL,
	"by_user" text,
	"by_name" text,
	"fields" text[],
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"lane" text NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"step_type" text NOT NULL,
	"statuses" text[] NOT NULL,
	"owner" jsonb NOT NULL,
	"checklist" boolean DEFAULT false NOT NULL,
	"optional" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"from_step" uuid NOT NULL,
	"to_step" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text,
	"label" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"kinds" text[] DEFAULT '{}'::text[] NOT NULL,
	"live_version" integer DEFAULT 1 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflows_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "workflow_id" uuid;
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "workflow_version" integer;
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "step_id" uuid;
--> statement-breakpoint
ALTER TABLE "item_events" ADD CONSTRAINT "item_events_item_id_content_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "item_events" ADD CONSTRAINT "item_events_by_user_users_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD CONSTRAINT "workflow_steps_version_id_workflow_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."workflow_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_version_id_workflow_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."workflow_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_from_step_workflow_steps_id_fk" FOREIGN KEY ("from_step") REFERENCES "public"."workflow_steps"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_transitions" ADD CONSTRAINT "workflow_transitions_to_step_workflow_steps_id_fk" FOREIGN KEY ("to_step") REFERENCES "public"."workflow_steps"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "item_events_item" ON "item_events" USING btree ("item_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_steps_key" ON "workflow_steps" USING btree ("version_id","key");
--> statement-breakpoint
CREATE INDEX "workflow_transitions_from" ON "workflow_transitions" USING btree ("from_step");
--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_versions_number" ON "workflow_versions" USING btree ("workflow_id","version");
--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_step_id_workflow_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."workflow_steps"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "qa_checklists" ADD COLUMN "stage" text DEFAULT 'qa2' NOT NULL;
--> statement-breakpoint
UPDATE "qa_checklists" SET "stage" = 'marketing' WHERE "kind" IN ('ad', 'landing', 'video', 'graphic');
--> statement-breakpoint
ALTER TABLE "qa_checklists" DROP CONSTRAINT "qa_checklists_pkey";
--> statement-breakpoint
INSERT INTO "qa_checklists" ("kind", "stage", "items") SELECT "kind", 'qa1', "items" FROM "qa_checklists" WHERE "stage" = 'qa2';
--> statement-breakpoint
ALTER TABLE "qa_checklists" ADD CONSTRAINT "qa_checklists_kind_stage_pk" PRIMARY KEY("kind","stage");
--> statement-breakpoint
ALTER TABLE "qa_checklists" ALTER COLUMN "stage" DROP DEFAULT;
--> statement-breakpoint
INSERT INTO "workflows" ("id", "key", "name", "description", "kinds", "live_version", "position") VALUES ('00000000-0000-4000-a000-000000000001', 'content', 'Content creation', 'Blogs and pages: written, checked three times, approved by the client, then published.', '{blog,location,service,experience,industry,benefit,product,collection,rental,owner,area}'::text[], 1, 1);
--> statement-breakpoint
INSERT INTO "workflow_versions" ("id", "workflow_id", "version", "status", "note") VALUES ('00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a000-000000000001', 1, 'live', 'The SEO SOP (docs/SEO-SOP-SPEC.md), stage 2');
--> statement-breakpoint
INSERT INTO "workflow_steps" ("id", "version_id", "key", "position", "lane", "label", "description", "step_type", "statuses", "owner", "checklist", "optional") VALUES
  ('00000000-0000-4000-a002-000000001001', '00000000-0000-4000-a001-000000000001', 'plan', 1, 'trigger', 'Planned', 'On the calendar, not started.', 'work', '{planned}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000001002', '00000000-0000-4000-a001-000000000001', 'produce', 2, 'produce', 'Writing', 'The writer drafts it and adds images. Work sent back by QA or the client comes back here.', 'work', '{drafting,needs_image,qa_failed,changes_requested}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000001003', '00000000-0000-4000-a001-000000000001', 'qa1', 3, 'qa1', 'QA1', 'A peer checks it against the checklist: anyone with QA sign-off except the writer.', 'review', '{peer_qa}'::text[], '{"rule":"signoff_not_author"}'::jsonb, true, false),
  ('00000000-0000-4000-a002-000000001004', '00000000-0000-4000-a001-000000000001', 'qa2', 4, 'qa2', 'QA2', 'The second check against the checklist.', 'review', '{internal_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "first_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), true, false),
  ('00000000-0000-4000-a002-000000001005', '00000000-0000-4000-a001-000000000001', 'final_qa', 5, 'final_qa', 'Final QA', 'The last check before the client.', 'review', '{final_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "final_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), false, false),
  ('00000000-0000-4000-a002-000000001006', '00000000-0000-4000-a001-000000000001', 'client', 6, 'client_approval', 'Client', 'The client approves it in their portal. Skipped for clients who don’t approve SEO work.', 'client', '{client_review}'::text[], '{"rule":"client"}'::jsonb, false, true),
  ('00000000-0000-4000-a002-000000001007', '00000000-0000-4000-a001-000000000001', 'ship', 7, 'ship', 'Approved', 'Ready to go out: dated, scheduled, then published.', 'ship', '{approved,scheduled}'::text[], '{"rule":"publishers"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000001008', '00000000-0000-4000-a001-000000000001', 'live', 8, 'close', 'Live', 'Published.', 'done', '{published,optimized}'::text[], '{"rule":"publishers"}'::jsonb, false, false);
--> statement-breakpoint
INSERT INTO "workflow_transitions" ("id", "version_id", "from_step", "to_step", "kind", "status", "label") VALUES
  ('00000000-0000-4000-a003-000000001001', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001001', '00000000-0000-4000-a002-000000001002', 'pass', NULL, 'Start writing'),
  ('00000000-0000-4000-a003-000000001002', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001002', '00000000-0000-4000-a002-000000001003', 'pass', NULL, 'Send to QA1'),
  ('00000000-0000-4000-a003-000000001003', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001002', '00000000-0000-4000-a002-000000001006', 'client_changes', NULL, 'Send the revision to the client'),
  ('00000000-0000-4000-a003-000000001004', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001003', '00000000-0000-4000-a002-000000001004', 'pass', NULL, 'Pass to QA2'),
  ('00000000-0000-4000-a003-000000001005', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001003', '00000000-0000-4000-a002-000000001002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000001006', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001004', '00000000-0000-4000-a002-000000001005', 'pass', NULL, 'Pass to Final QA'),
  ('00000000-0000-4000-a003-000000001007', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001004', '00000000-0000-4000-a002-000000001002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000001008', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001005', '00000000-0000-4000-a002-000000001006', 'pass', NULL, 'Approve and send to the client'),
  ('00000000-0000-4000-a003-000000001009', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001005', '00000000-0000-4000-a002-000000001002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000001010', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001006', '00000000-0000-4000-a002-000000001007', 'pass', NULL, 'Approve'),
  ('00000000-0000-4000-a003-000000001011', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001006', '00000000-0000-4000-a002-000000001002', 'client_changes', 'changes_requested', 'Ask for changes'),
  ('00000000-0000-4000-a003-000000001012', '00000000-0000-4000-a001-000000000001', '00000000-0000-4000-a002-000000001007', '00000000-0000-4000-a002-000000001008', 'pass', NULL, 'Mark published');
--> statement-breakpoint
INSERT INTO "workflows" ("id", "key", "name", "description", "kinds", "live_version", "position") VALUES ('00000000-0000-4000-a000-000000000002', 'refresh', 'Content refresh', 'An existing page updated: checked three times, then published. No client step.', '{}'::text[], 1, 2);
--> statement-breakpoint
INSERT INTO "workflow_versions" ("id", "workflow_id", "version", "status", "note") VALUES ('00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a000-000000000002', 1, 'live', 'The SEO SOP (docs/SEO-SOP-SPEC.md), stage 2');
--> statement-breakpoint
INSERT INTO "workflow_steps" ("id", "version_id", "key", "position", "lane", "label", "description", "step_type", "statuses", "owner", "checklist", "optional") VALUES
  ('00000000-0000-4000-a002-000000002001', '00000000-0000-4000-a001-000000000002', 'plan', 1, 'trigger', 'Planned', 'On the calendar, not started.', 'work', '{planned}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000002002', '00000000-0000-4000-a001-000000000002', 'produce', 2, 'produce', 'Writing', 'The writer drafts it and adds images. Work sent back by QA or the client comes back here.', 'work', '{drafting,needs_image,qa_failed,changes_requested}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000002003', '00000000-0000-4000-a001-000000000002', 'qa1', 3, 'qa1', 'QA1', 'A peer checks it against the checklist: anyone with QA sign-off except the writer.', 'review', '{peer_qa}'::text[], '{"rule":"signoff_not_author"}'::jsonb, true, false),
  ('00000000-0000-4000-a002-000000002004', '00000000-0000-4000-a001-000000000002', 'qa2', 4, 'qa2', 'QA2', 'The second check against the checklist.', 'review', '{internal_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "first_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), true, false),
  ('00000000-0000-4000-a002-000000002005', '00000000-0000-4000-a001-000000000002', 'final_qa', 5, 'final_qa', 'Final QA', 'The last check before the client.', 'review', '{final_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "final_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), false, false),
  ('00000000-0000-4000-a002-000000002006', '00000000-0000-4000-a001-000000000002', 'ship', 6, 'ship', 'Approved', 'Ready to go out: dated, scheduled, then published.', 'ship', '{approved,scheduled}'::text[], '{"rule":"publishers"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000002007', '00000000-0000-4000-a001-000000000002', 'live', 7, 'close', 'Live', 'Published.', 'done', '{published,optimized}'::text[], '{"rule":"publishers"}'::jsonb, false, false);
--> statement-breakpoint
INSERT INTO "workflow_transitions" ("id", "version_id", "from_step", "to_step", "kind", "status", "label") VALUES
  ('00000000-0000-4000-a003-000000002001', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002001', '00000000-0000-4000-a002-000000002002', 'pass', NULL, 'Start writing'),
  ('00000000-0000-4000-a003-000000002002', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002002', '00000000-0000-4000-a002-000000002003', 'pass', NULL, 'Send to QA1'),
  ('00000000-0000-4000-a003-000000002003', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002003', '00000000-0000-4000-a002-000000002004', 'pass', NULL, 'Pass to QA2'),
  ('00000000-0000-4000-a003-000000002004', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002003', '00000000-0000-4000-a002-000000002002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000002005', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002004', '00000000-0000-4000-a002-000000002005', 'pass', NULL, 'Pass to Final QA'),
  ('00000000-0000-4000-a003-000000002006', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002004', '00000000-0000-4000-a002-000000002002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000002007', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002005', '00000000-0000-4000-a002-000000002006', 'pass', NULL, 'Approve'),
  ('00000000-0000-4000-a003-000000002008', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002005', '00000000-0000-4000-a002-000000002002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000002009', '00000000-0000-4000-a001-000000000002', '00000000-0000-4000-a002-000000002006', '00000000-0000-4000-a002-000000002007', 'pass', NULL, 'Mark published');
--> statement-breakpoint
INSERT INTO "workflows" ("id", "key", "name", "description", "kinds", "live_version", "position") VALUES ('00000000-0000-4000-a000-000000000003', 'gbp', 'GBP posts', 'Google Business Profile posts: written with an image, checked three times, approved by the client if they approve SEO work, then posted.', '{gbp}'::text[], 1, 3);
--> statement-breakpoint
INSERT INTO "workflow_versions" ("id", "workflow_id", "version", "status", "note") VALUES ('00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a000-000000000003', 1, 'live', 'The SEO SOP (docs/SEO-SOP-SPEC.md), stage 2');
--> statement-breakpoint
INSERT INTO "workflow_steps" ("id", "version_id", "key", "position", "lane", "label", "description", "step_type", "statuses", "owner", "checklist", "optional") VALUES
  ('00000000-0000-4000-a002-000000003001', '00000000-0000-4000-a001-000000000003', 'plan', 1, 'trigger', 'Planned', 'On the calendar, not started.', 'work', '{planned}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000003002', '00000000-0000-4000-a001-000000000003', 'produce', 2, 'produce', 'Writing', 'The post is written and an image added. Work sent back by QA or the client comes back here.', 'work', '{drafting,needs_image,qa_failed,changes_requested}'::text[], '{"rule":"editors"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000003003', '00000000-0000-4000-a001-000000000003', 'qa1', 3, 'qa1', 'QA1', 'A peer checks it against the checklist: anyone with QA sign-off except the writer.', 'review', '{peer_qa}'::text[], '{"rule":"signoff_not_author"}'::jsonb, true, false),
  ('00000000-0000-4000-a002-000000003004', '00000000-0000-4000-a001-000000000003', 'qa2', 4, 'qa2', 'QA2', 'The second check against the checklist.', 'review', '{internal_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "first_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), true, false),
  ('00000000-0000-4000-a002-000000003005', '00000000-0000-4000-a001-000000000003', 'final_qa', 5, 'final_qa', 'Final QA', 'The last check before the client.', 'review', '{final_qa}'::text[], (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('rule', 'users', 'users', jsonb_agg("id" ORDER BY "name", "username")) ELSE '{"rule":"signoff_not_author"}'::jsonb END FROM "users" WHERE "final_reviewer" AND "deactivated_at" IS NULL AND "agency_role" IS NOT NULL), false, false),
  ('00000000-0000-4000-a002-000000003006', '00000000-0000-4000-a001-000000000003', 'client', 6, 'client_approval', 'Client', 'The client approves it in their portal. Skipped for clients who don’t approve SEO work.', 'client', '{client_review}'::text[], '{"rule":"client"}'::jsonb, false, true),
  ('00000000-0000-4000-a002-000000003007', '00000000-0000-4000-a001-000000000003', 'ship', 7, 'ship', 'Approved', 'Ready to go out: dated, scheduled, then published.', 'ship', '{approved,scheduled}'::text[], '{"rule":"publishers"}'::jsonb, false, false),
  ('00000000-0000-4000-a002-000000003008', '00000000-0000-4000-a001-000000000003', 'live', 8, 'close', 'Live', 'Published.', 'done', '{published,optimized}'::text[], '{"rule":"publishers"}'::jsonb, false, false);
--> statement-breakpoint
INSERT INTO "workflow_transitions" ("id", "version_id", "from_step", "to_step", "kind", "status", "label") VALUES
  ('00000000-0000-4000-a003-000000003001', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003001', '00000000-0000-4000-a002-000000003002', 'pass', NULL, 'Start writing'),
  ('00000000-0000-4000-a003-000000003002', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003002', '00000000-0000-4000-a002-000000003003', 'pass', NULL, 'Send to QA1'),
  ('00000000-0000-4000-a003-000000003003', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003002', '00000000-0000-4000-a002-000000003006', 'client_changes', NULL, 'Send the revision to the client'),
  ('00000000-0000-4000-a003-000000003004', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003003', '00000000-0000-4000-a002-000000003004', 'pass', NULL, 'Pass to QA2'),
  ('00000000-0000-4000-a003-000000003005', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003003', '00000000-0000-4000-a002-000000003002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000003006', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003004', '00000000-0000-4000-a002-000000003005', 'pass', NULL, 'Pass to Final QA'),
  ('00000000-0000-4000-a003-000000003007', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003004', '00000000-0000-4000-a002-000000003002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000003008', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003005', '00000000-0000-4000-a002-000000003006', 'pass', NULL, 'Approve and send to the client'),
  ('00000000-0000-4000-a003-000000003009', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003005', '00000000-0000-4000-a002-000000003002', 'fail', 'qa_failed', 'Send back to the writer'),
  ('00000000-0000-4000-a003-000000003010', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003006', '00000000-0000-4000-a002-000000003007', 'pass', NULL, 'Approve'),
  ('00000000-0000-4000-a003-000000003011', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003006', '00000000-0000-4000-a002-000000003002', 'client_changes', 'changes_requested', 'Ask for changes'),
  ('00000000-0000-4000-a003-000000003012', '00000000-0000-4000-a001-000000000003', '00000000-0000-4000-a002-000000003007', '00000000-0000-4000-a002-000000003008', 'pass', NULL, 'Mark published');
--> statement-breakpoint
UPDATE "qa_reviews" SET "stage" = 'qa2' WHERE "stage" = 'qa';
--> statement-breakpoint
UPDATE "qa_reviews" SET "stage" = 'final_qa' WHERE "stage" = 'final';
--> statement-breakpoint
UPDATE "status_log" SET "via" = 'qa2' WHERE "via" = 'qa';
--> statement-breakpoint
UPDATE "status_log" SET "via" = 'final_qa' WHERE "via" = 'final';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "content_items_step"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE wid uuid; wver integer;
BEGIN
  -- a deliverable whose type changes starts again on that type's workflow; a new workflow means its live version
  IF TG_OP = 'UPDATE' THEN
    IF NEW.kind IS DISTINCT FROM OLD.kind THEN
      NEW.workflow_id := NULL; NEW.workflow_version := NULL;
    ELSIF NEW.workflow_id IS DISTINCT FROM OLD.workflow_id AND NEW.workflow_version IS NOT DISTINCT FROM OLD.workflow_version THEN
      NEW.workflow_version := NULL;
    END IF;
  END IF;
  -- no workflow yet: the one its type starts on (marketing types have none yet)
  IF NEW.workflow_id IS NULL THEN
    SELECT w.id, w.live_version INTO wid, wver FROM workflows w WHERE NEW.kind = ANY(w.kinds) ORDER BY w.position LIMIT 1;
    NEW.workflow_id := wid; NEW.workflow_version := wver;
  ELSIF NEW.workflow_version IS NULL THEN
    SELECT w.live_version INTO NEW.workflow_version FROM workflows w WHERE w.id = NEW.workflow_id;
  END IF;
  -- the step on its own version whose statuses include its status (none: a status that workflow doesn't use)
  SELECT s.id INTO NEW.step_id FROM workflow_steps s JOIN workflow_versions v ON v.id = s.version_id
    WHERE v.workflow_id = NEW.workflow_id AND v.version = NEW.workflow_version AND NEW.status = ANY(s.statuses)
    ORDER BY s.position LIMIT 1;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "content_items_step" BEFORE INSERT OR UPDATE OF "status", "kind", "workflow_id", "workflow_version" ON "content_items" FOR EACH ROW EXECUTE FUNCTION "content_items_step"();
--> statement-breakpoint
-- every SEO deliverable gets its workflow and step
UPDATE "content_items" SET "status" = "status";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "first_reviewer";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "final_reviewer";
