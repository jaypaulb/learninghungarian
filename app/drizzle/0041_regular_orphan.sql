CREATE TABLE "owner_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"section" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"question" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"link" text,
	"answer" text,
	"note" text DEFAULT '' NOT NULL,
	"answered_at" timestamp with time zone
);
