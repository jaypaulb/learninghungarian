CREATE TABLE IF NOT EXISTS "drill_frames" (
	"drill_id" text NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"frame" jsonb NOT NULL,
	CONSTRAINT "drill_frames_drill_id_id_pk" PRIMARY KEY("drill_id","id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "drills" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"skill" text NOT NULL,
	"level" "cefr_tier" NOT NULL,
	"status" "lesson_status" NOT NULL,
	"srs" jsonb NOT NULL,
	"content_version" integer NOT NULL,
	"content_hash" text NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "drill_frames" ADD CONSTRAINT "drill_frames_drill_id_drills_id_fk" FOREIGN KEY ("drill_id") REFERENCES "public"."drills"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
