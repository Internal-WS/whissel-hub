-- One status track for deliverables (src/lib/seo.ts): "Ready to write" becomes a real status on the workflows' Plan step,
-- replacing ai_status = 'queued' ("sent for writing"), and "Needs image" stops being a status (sending to QA1 checks for a
-- photo instead). Each change is written to status_log (via 'tidy'), so it shows in the deliverable's History.

-- the Plan step holds Ready to write too (the trigger keeps content_items.step_id in line from these arrays)
UPDATE "workflow_steps" SET "statuses" = array_append("statuses", 'ready')
  WHERE "key" = 'plan' AND 'planned' = ANY("statuses") AND NOT ('ready' = ANY("statuses"));
--> statement-breakpoint

-- keywords sent for writing (or that the API writer couldn't write) and not written yet: Ready to write
INSERT INTO "status_log" ("item_id", "from_status", "to_status", "from_published_at", "from_publish_date", "from_live_url", "via")
  SELECT "id", "status", 'ready', "published_at", "publish_date", "live_url", 'tidy' FROM "content_items"
  WHERE "status" IN ('planned', 'drafting') AND "ai_status" IN ('queued', 'failed') AND coalesce("content", '') = '';
--> statement-breakpoint
UPDATE "content_items" SET "status" = 'ready', "updated_at" = now()
  WHERE "status" IN ('planned', 'drafting') AND "ai_status" IN ('queued', 'failed') AND coalesce("content", '') = '';
--> statement-breakpoint
-- "queued" no longer means anything: Ready to write is the status
UPDATE "content_items" SET "ai_status" = NULL WHERE "ai_status" = 'queued';
--> statement-breakpoint
-- flagged ones are handed back to planning, with their reason
INSERT INTO "status_log" ("item_id", "from_status", "to_status", "from_published_at", "from_publish_date", "from_live_url", "via")
  SELECT "id", "status", 'planned', "published_at", "publish_date", "live_url", 'tidy' FROM "content_items"
  WHERE "status" = 'drafting' AND "ai_status" = 'flagged' AND coalesce("content", '') = '';
--> statement-breakpoint
UPDATE "content_items" SET "status" = 'planned', "updated_at" = now()
  WHERE "status" = 'drafting' AND "ai_status" = 'flagged' AND coalesce("content", '') = '';
--> statement-breakpoint

-- Needs image → Writing (the photo check happens when it's sent to QA1)
INSERT INTO "status_log" ("item_id", "from_status", "to_status", "from_published_at", "from_publish_date", "from_live_url", "via")
  SELECT "id", "status", 'drafting', "published_at", "publish_date", "live_url", 'tidy' FROM "content_items" WHERE "status" = 'needs_image';
--> statement-breakpoint
UPDATE "content_items" SET "status" = 'drafting', "updated_at" = now() WHERE "status" = 'needs_image';
--> statement-breakpoint
UPDATE "workflow_steps" SET "statuses" = array_remove("statuses", 'needs_image') WHERE 'needs_image' = ANY("statuses");
