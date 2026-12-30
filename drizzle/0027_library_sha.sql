ALTER TABLE "library_images" ADD COLUMN "content_sha256" text;--> statement-breakpoint
CREATE INDEX "library_images_sha" ON "library_images" USING btree ("client_id","content_sha256");