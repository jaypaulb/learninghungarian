CREATE TABLE IF NOT EXISTS "exercise_tags" (
	"exercise_id" text NOT NULL,
	"tag" text NOT NULL,
	CONSTRAINT "exercise_tags_exercise_id_tag_pk" PRIMARY KEY("exercise_id","tag")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_skill_state" (
	"user_id" uuid NOT NULL,
	"tag" text NOT NULL,
	"attempts" integer NOT NULL,
	"correct" integer NOT NULL,
	"score" real NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_skill_state_user_id_tag_pk" PRIMARY KEY("user_id","tag")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "exercise_tags" ADD CONSTRAINT "exercise_tags_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_skill_state" ADD CONSTRAINT "user_skill_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
