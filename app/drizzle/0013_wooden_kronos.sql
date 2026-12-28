CREATE TABLE IF NOT EXISTS "dict_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"lemma" text NOT NULL,
	"lemma_plain" text NOT NULL,
	"pos" text NOT NULL,
	"glosses" jsonb NOT NULL,
	"glosses_text" text NOT NULL,
	"ipa" text,
	"audio" jsonb,
	"source_url" text NOT NULL,
	"freq_rank" integer,
	"level" text,
	"retired_at" timestamp with time zone,
	CONSTRAINT "dict_entries_lemma_pos_unique" UNIQUE("lemma","pos")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dict_forms" (
	"form" text NOT NULL,
	"form_plain" text NOT NULL,
	"entry_id" integer NOT NULL,
	"tags" text[] NOT NULL,
	"raw_tags" text[] NOT NULL,
	"uncertain" boolean DEFAULT false NOT NULL,
	CONSTRAINT "dict_forms_form_entry_id_tags_unique" UNIQUE("form","entry_id","tags")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dict_meta" (
	"source" text PRIMARY KEY NOT NULL,
	"revision" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entries" integer NOT NULL,
	"forms" integer NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dict_forms" ADD CONSTRAINT "dict_forms_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dict_entries_lemma_plain_idx" ON "dict_entries" USING btree ("lemma_plain" text_pattern_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dict_entries_glosses_fts_idx" ON "dict_entries" USING gin (to_tsvector('english', "glosses_text"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dict_forms_form_plain_index" ON "dict_forms" USING btree ("form_plain");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dict_forms_entry_id_index" ON "dict_forms" USING btree ("entry_id");