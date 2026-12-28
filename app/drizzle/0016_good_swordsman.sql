CREATE TABLE IF NOT EXISTS "grammar_topics" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"level" "cefr_tier" NOT NULL,
	"skill" text NOT NULL,
	"status" "lesson_status" NOT NULL,
	"drill_id" text NOT NULL,
	"lessons" text[] NOT NULL,
	"related" text[] NOT NULL,
	"blocks" jsonb NOT NULL,
	"sources" jsonb NOT NULL,
	"content_version" integer NOT NULL,
	"content_hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "grammar_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "grammar_topics" ADD CONSTRAINT "grammar_topics_drill_id_drills_id_fk" FOREIGN KEY ("drill_id") REFERENCES "public"."drills"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
