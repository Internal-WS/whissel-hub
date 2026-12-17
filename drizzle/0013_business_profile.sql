CREATE TABLE "gbp_daily" (
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"day" date NOT NULL,
	"search_views" integer DEFAULT 0 NOT NULL,
	"maps_views" integer DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"directions" integer DEFAULT 0 NOT NULL,
	"website_clicks" integer DEFAULT 0 NOT NULL,
	"bookings" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "gbp_daily_client_id_location_day_pk" PRIMARY KEY("client_id","location","day")
);
--> statement-breakpoint
CREATE TABLE "gbp_locations_current" (
	"client_id" uuid NOT NULL,
	"location" text NOT NULL,
	"title" text,
	"address" text,
	"rating" numeric,
	"review_count" integer,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gbp_locations_current_client_id_location_pk" PRIMARY KEY("client_id","location")
);
--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "gbp_locations" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "gbp_daily" ADD CONSTRAINT "gbp_daily_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbp_locations_current" ADD CONSTRAINT "gbp_locations_current_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;