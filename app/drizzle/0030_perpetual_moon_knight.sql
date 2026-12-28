CREATE TABLE IF NOT EXISTS "speech_clips" (
	"id" text PRIMARY KEY NOT NULL,
	"audio" "bytea" NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "speech_days" (
	"user_id" uuid NOT NULL,
	"day" text NOT NULL,
	"characters" bigint NOT NULL,
	CONSTRAINT "speech_days_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "speech_months" (
	"month" text PRIMARY KEY NOT NULL,
	"characters" bigint NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "speech_days" ADD CONSTRAINT "speech_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
