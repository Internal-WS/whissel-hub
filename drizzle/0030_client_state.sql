CREATE TYPE "public"."client_state" AS ENUM('active', 'paused', 'lost');--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "state" "client_state" DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "state_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "private_to" text;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_private_to_users_id_fk" FOREIGN KEY ("private_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "clients" SET "state" = 'paused', "state_changed_at" = now() WHERE "active" = false;
