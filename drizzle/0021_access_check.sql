ALTER TABLE "onboarding_steps" ADD COLUMN "client_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "onboarding_steps" ADD COLUMN "client_done_by" text;--> statement-breakpoint
ALTER TABLE "onboarding_steps" ADD COLUMN "team_note" text;--> statement-breakpoint
ALTER TABLE "onboarding_steps" ADD CONSTRAINT "onboarding_steps_client_done_by_users_id_fk" FOREIGN KEY ("client_done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;