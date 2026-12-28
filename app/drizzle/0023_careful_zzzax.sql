CREATE TABLE IF NOT EXISTS "user_story_progress" (
	"user_id" uuid NOT NULL,
	"story_id" text NOT NULL,
	"status" text NOT NULL,
	"last_position" integer DEFAULT 0 NOT NULL,
	"finished_at" timestamp with time zone,
	"last_reading_id" uuid,
	CONSTRAINT "user_story_progress_user_id_story_id_pk" PRIMARY KEY("user_id","story_id")
);
--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_story_progress" ADD CONSTRAINT "user_story_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_story_progress" ADD CONSTRAINT "user_story_progress_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
