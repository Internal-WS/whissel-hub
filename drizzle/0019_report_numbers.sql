-- The monthly SEO report's numbers: seo_monthly (GA4, Search Console and Business Profile per client and month, pulled
-- nightly by src/jobs/seoMonth.ts), the team's notes under each section (seo_reports.notes), and the phone/computer split
-- of Business Profile views. AIclicks isn't used (18 Dec 2026): its brand IDs and the unused AI visibility column go.
CREATE TABLE "seo_monthly" (
	"client_id" uuid NOT NULL,
	"month" date NOT NULL,
	"source" text NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seo_monthly_client_id_month_source_pk" PRIMARY KEY("client_id","month","source")
);
--> statement-breakpoint
ALTER TABLE "gbp_daily" ADD COLUMN "search_mobile" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "gbp_daily" ADD COLUMN "maps_mobile" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_reports" ADD COLUMN "notes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "seo_monthly" ADD CONSTRAINT "seo_monthly_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_daily" DROP COLUMN "ai_visibility";--> statement-breakpoint
ALTER TABLE "clients" DROP COLUMN "aiclicks_domain";