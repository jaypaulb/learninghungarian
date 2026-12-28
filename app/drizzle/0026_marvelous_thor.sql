CREATE TABLE IF NOT EXISTS "user_daily" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"active_ms" integer DEFAULT 0 NOT NULL,
	"minutes" integer GENERATED ALWAYS AS (active_ms / 60000) STORED NOT NULL,
	"reviews" integer DEFAULT 0 NOT NULL,
	"exercises" integer DEFAULT 0 NOT NULL,
	"stories" integer DEFAULT 0 NOT NULL,
	"counted_until" timestamp with time zone,
	CONSTRAINT "user_daily_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_daily" ADD CONSTRAINT "user_daily_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
