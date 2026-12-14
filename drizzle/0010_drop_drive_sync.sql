DROP INDEX "library_images_drive";--> statement-breakpoint
ALTER TABLE "clients" DROP COLUMN "photos_synced_at";--> statement-breakpoint
ALTER TABLE "clients" DROP COLUMN "photos_sync_error";--> statement-breakpoint
ALTER TABLE "library_images" DROP COLUMN "drive_file_id";--> statement-breakpoint
ALTER TABLE "library_images" DROP COLUMN "drive_name";--> statement-breakpoint
ALTER TABLE "library_images" DROP COLUMN "drive_url";