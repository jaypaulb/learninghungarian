CREATE TABLE IF NOT EXISTS "conversation_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scenario_id" text NOT NULL,
	"transcript" jsonb NOT NULL,
	"feedback" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scenarios" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"level" "cefr_tier" NOT NULL,
	"register" text NOT NULL,
	"setting" text NOT NULL,
	"ai_role" text NOT NULL,
	"learner_role" text NOT NULL,
	"goals" jsonb NOT NULL,
	"opening" jsonb NOT NULL,
	"phrases" jsonb NOT NULL,
	"max_turns" integer NOT NULL,
	"status" "lesson_status" NOT NULL,
	"content_version" integer NOT NULL,
	"content_hash" text NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "conversation_sessions" ADD CONSTRAINT "conversation_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "conversation_sessions" ADD CONSTRAINT "conversation_sessions_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversation_sessions_user_id_started_at_index" ON "conversation_sessions" USING btree ("user_id","started_at");