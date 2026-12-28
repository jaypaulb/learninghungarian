ALTER TABLE "dict_forms" ADD COLUMN "position" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "dict_forms" ADD COLUMN "other_word" boolean DEFAULT false NOT NULL;