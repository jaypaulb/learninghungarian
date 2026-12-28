CREATE TABLE IF NOT EXISTS "content_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_id" integer NOT NULL,
	"reviewer_id" uuid,
	"content_hash" text NOT NULL,
	"hu" text NOT NULL,
	"verdict" text NOT NULL,
	"correction" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dismissed_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	CONSTRAINT "content_reviews_verdict_check" CHECK ("content_reviews"."verdict" IN ('ok', 'fix'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "review_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"owner_id" text NOT NULL,
	"ref" text NOT NULL,
	"file" text,
	"level" text,
	"hu" text NOT NULL,
	"en" text,
	"audio_url" text,
	"content_hash" text NOT NULL,
	"current" boolean DEFAULT true NOT NULL,
	"on_page" boolean DEFAULT true NOT NULL,
	CONSTRAINT "review_items_wording" UNIQUE("kind","owner_id","ref","content_hash")
);
--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'learner' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_item_id_review_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."review_items"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "content_reviews" ADD CONSTRAINT "content_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_reviews_hash_idx" ON "content_reviews" USING btree ("content_hash","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_reviews_reviewer_idx" ON "content_reviews" USING btree ("reviewer_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "review_items_hash_idx" ON "review_items" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "review_items_owner_idx" ON "review_items" USING btree ("kind","owner_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('learner', 'reviewer'));