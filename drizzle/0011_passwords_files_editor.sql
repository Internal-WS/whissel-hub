-- Hand-edited. The new role is made by renaming the old type and making a new one, because Postgres won't let a value
-- added with ADD VALUE be used in the same transaction (drizzle runs pending migrations in one transaction).
-- Everyone who was an admin becomes a super admin, so nobody loses the right to manage people.
ALTER TYPE "public"."agency_role" RENAME TO "agency_role_old";--> statement-breakpoint
CREATE TYPE "public"."agency_role" AS ENUM('super_admin', 'admin', 'team');--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "agency_role" TYPE "public"."agency_role" USING (CASE WHEN "agency_role"::text = 'admin' THEN 'super_admin' ELSE "agency_role"::text END)::"public"."agency_role";--> statement-breakpoint
DROP TYPE "public"."agency_role_old";--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"actor" text,
	"action" text NOT NULL,
	"target_user_id" text,
	"target" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"client_visible" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" text NOT NULL,
	"purpose" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer,
	"sha256" text,
	"original_name" text,
	"client_id" uuid,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "content_json" jsonb;--> statement-breakpoint
ALTER TABLE "library_images" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "library_images" ADD COLUMN "preview_file_id" uuid;--> statement-breakpoint
-- Hand-edited: usernames for existing people come from their email (the part before the @, letters, digits . _ - only),
-- made unique with part of their id when two would be the same.
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
WITH base AS (
	SELECT "id", left(regexp_replace(lower(split_part("email", '@', 1)), '[^a-z0-9._-]', '', 'g'), 30) AS b FROM "users"
)
UPDATE "users" u SET "username" = CASE WHEN length(base.b) >= 3 THEN base.b ELSE base.b || '-' || substr(u."id", 1, 4) END
FROM base WHERE base."id" = u."id";--> statement-breakpoint
UPDATE "users" u SET "username" = u."username" || '-' || substr(u."id", 1, 8)
WHERE EXISTS (SELECT 1 FROM "users" o WHERE lower(o."username") = lower(u."username") AND o."id" < u."id");--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "username" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "password_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "failed_logins" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp with time zone;--> statement-breakpoint
-- Hand-edited: last sign-in from the old email-link sessions (they lasted 30 days from the last visit), else the first sign-in.
UPDATE "users" u SET "last_login_at" = greatest(u."email_verified" AT TIME ZONE 'UTC', s.last_seen)
FROM (SELECT "user_id", max("expires" AT TIME ZONE 'UTC') - interval '30 days' AS last_seen FROM "sessions" GROUP BY "user_id") s
WHERE s."user_id" = u."id";--> statement-breakpoint
UPDATE "users" SET "last_login_at" = "email_verified" AT TIME ZONE 'UTC' WHERE "last_login_at" IS NULL AND "email_verified" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_attachments" ADD CONSTRAINT "content_attachments_item_id_content_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."content_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_attachments" ADD CONSTRAINT "content_attachments_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_attachments" ADD CONSTRAINT "content_attachments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_target" ON "audit_log" USING btree ("target_user_id","at");--> statement-breakpoint
CREATE INDEX "audit_log_at" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "content_attachments_item" ON "content_attachments" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "content_attachments_file" ON "content_attachments" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "files_client" ON "files" USING btree ("client_id","purpose");--> statement-breakpoint
ALTER TABLE "library_images" ADD CONSTRAINT "library_images_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_images" ADD CONSTRAINT "library_images_preview_file_id_files_id_fk" FOREIGN KEY ("preview_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username" ON "users" USING btree (lower("username"));--> statement-breakpoint
-- Hand-edited: a files row for every image-library photo and preview already saved, so each one has a database record.
INSERT INTO "files" ("storage_key", "purpose", "content_type", "size_bytes", "original_name", "client_id", "uploaded_by", "created_at")
SELECT 'library/' || "client_id" || '/' || "file_name", 'library', CASE WHEN "file_name" LIKE '%.gif' THEN 'image/gif' ELSE 'image/webp' END,
	"size_bytes", "original_name", "client_id", "uploaded_by", "created_at"
FROM "library_images" ON CONFLICT ("storage_key") DO NOTHING;--> statement-breakpoint
INSERT INTO "files" ("storage_key", "purpose", "content_type", "client_id", "uploaded_by", "created_at")
SELECT 'library/' || "client_id" || '/' || "preview_name", 'library_preview', 'image/jpeg', "client_id", "uploaded_by", "created_at"
FROM "library_images" ON CONFLICT ("storage_key") DO NOTHING;--> statement-breakpoint
UPDATE "library_images" li SET "file_id" = f."id" FROM "files" f WHERE f."storage_key" = 'library/' || li."client_id" || '/' || li."file_name";--> statement-breakpoint
UPDATE "library_images" li SET "preview_file_id" = f."id" FROM "files" f WHERE f."storage_key" = 'library/' || li."client_id" || '/' || li."preview_name";
