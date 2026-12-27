CREATE TABLE IF NOT EXISTS "review_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"srs_item_id" text NOT NULL,
	"skill" text NOT NULL,
	"modality" text NOT NULL,
	"direction" text NOT NULL,
	"rating" smallint NOT NULL,
	"event_id" uuid NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL,
	"elapsed_days" real,
	"scheduled_days" real NOT NULL,
	CONSTRAINT "review_log_user_id_event_id_srs_item_id_unique" UNIQUE("user_id","event_id","srs_item_id")
);
--> statement-breakpoint
ALTER TABLE "user_srs_state" ADD COLUMN "stability" real;--> statement-breakpoint
ALTER TABLE "user_srs_state" ADD COLUMN "difficulty" real;--> statement-breakpoint
ALTER TABLE "user_srs_state" ADD COLUMN "fsrs_state" smallint;--> statement-breakpoint
ALTER TABLE "user_srs_state" ADD COLUMN "last_review_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_srs_state" ADD COLUMN "scheduler" text DEFAULT 'sm2' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "review_log" ADD CONSTRAINT "review_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "review_log" ADD CONSTRAINT "review_log_srs_item_id_srs_items_id_fk" FOREIGN KEY ("srs_item_id") REFERENCES "public"."srs_items"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
