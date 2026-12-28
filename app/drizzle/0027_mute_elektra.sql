CREATE TABLE IF NOT EXISTS "speech_clips" (
	"id" text PRIMARY KEY NOT NULL,
	"audio" "bytea" NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "speech_months" (
	"month" text PRIMARY KEY NOT NULL,
	"characters" bigint NOT NULL
);
