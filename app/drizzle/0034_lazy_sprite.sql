ALTER TABLE "user_srs_state" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
UPDATE "user_srs_state" SET "suspended_at" = now() WHERE "lapses" >= 8;
