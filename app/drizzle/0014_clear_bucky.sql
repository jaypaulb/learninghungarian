CREATE TABLE IF NOT EXISTS "ai_budget" (
	"month" text PRIMARY KEY NOT NULL,
	"reserved_usd" numeric(10, 4) DEFAULT '0' NOT NULL,
	"spent_usd" numeric(10, 4) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month" text NOT NULL,
	"usd" numeric(10, 4) NOT NULL,
	"expired" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "jobs" jsonb DEFAULT '{}'::jsonb NOT NULL;