-- Hand-edited. Page access (src/lib/access.ts): each team member's level on each page, set by super admins.
-- Nobody's access changes on the day this runs: the team keeps what the team could do before (every page, the client
-- list view only), and admins keep what admins could do (All clients: Edit too). The 'admin' role goes: admins become team.
ALTER TABLE "users" ADD COLUMN "page_access" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "users" SET "page_access" = '{"clients":"view","onboarding":"edit","strategy":"edit","calendar":"edit","content":"edit","gbp":"edit","images":"edit","qa":"edit_signoff","approvals":"edit","publishing":"edit","analytics":"edit","pipeline":"edit","marketing":"edit"}'::jsonb WHERE "agency_role" = 'team';--> statement-breakpoint
UPDATE "users" SET "page_access" = '{"clients":"edit","onboarding":"edit","strategy":"edit","calendar":"edit","content":"edit","gbp":"edit","images":"edit","qa":"edit_signoff","approvals":"edit","publishing":"edit","analytics":"edit","pipeline":"edit","marketing":"edit"}'::jsonb, "agency_role" = 'team' WHERE "agency_role" = 'admin';--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "agency_role" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."agency_role";--> statement-breakpoint
CREATE TYPE "public"."agency_role" AS ENUM('super_admin', 'team');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "agency_role" SET DATA TYPE "public"."agency_role" USING "agency_role"::"public"."agency_role";
