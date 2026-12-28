CREATE TABLE IF NOT EXISTS "stories" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"title_en" text NOT NULL,
	"level" "cefr_tier" NOT NULL,
	"series" text NOT NULL,
	"position" integer NOT NULL,
	"status" "lesson_status" NOT NULL,
	"content_version" integer NOT NULL,
	"minutes" integer NOT NULL,
	"illustration" jsonb,
	"new_words" jsonb NOT NULL,
	"phrases" jsonb NOT NULL,
	"provenance" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "story_lemmas" (
	"story_id" text NOT NULL,
	"entry_id" integer NOT NULL,
	"occurrences" integer NOT NULL,
	CONSTRAINT "story_lemmas_story_id_entry_id_pk" PRIMARY KEY("story_id","entry_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "story_sentences" (
	"story_id" text NOT NULL,
	"position" integer NOT NULL,
	"sid" text NOT NULL,
	"hu" text NOT NULL,
	"en" text NOT NULL,
	"speaker" text,
	"tokens" jsonb NOT NULL,
	CONSTRAINT "story_sentences_story_id_position_pk" PRIMARY KEY("story_id","position")
);
--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "story_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "story_lemmas" ADD CONSTRAINT "story_lemmas_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "story_lemmas" ADD CONSTRAINT "story_lemmas_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "story_sentences" ADD CONSTRAINT "story_sentences_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exercises" ADD CONSTRAINT "exercises_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_one_owner" CHECK (num_nonnulls("exercises"."lesson_id", "exercises"."assessment_id", "exercises"."story_id") = 1);