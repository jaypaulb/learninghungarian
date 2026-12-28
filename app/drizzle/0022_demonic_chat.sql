CREATE TABLE IF NOT EXISTS "sentence_lemmas" (
	"sentence_id" integer NOT NULL,
	"entry_id" integer NOT NULL,
	"certain" boolean NOT NULL,
	CONSTRAINT "sentence_lemmas_sentence_id_entry_id_pk" PRIMARY KEY("sentence_id","entry_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sentences" (
	"id" serial PRIMARY KEY NOT NULL,
	"hu" text NOT NULL,
	"en" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"author" text NOT NULL,
	"licence" text NOT NULL,
	"licence_url" text NOT NULL,
	"en_source_id" text NOT NULL,
	"en_author" text NOT NULL,
	"en_licence" text NOT NULL,
	"en_licence_url" text NOT NULL,
	"level" text,
	CONSTRAINT "sentences_source_source_id_unique" UNIQUE("source","source_id"),
	CONSTRAINT "sentences_credit_not_blank" CHECK ("sentences"."author" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."source_id" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."licence" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."licence_url" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."en_author" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."en_source_id" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."en_licence" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' and "sentences"."en_licence_url" ~ '[^\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sentence_lemmas" ADD CONSTRAINT "sentence_lemmas_sentence_id_sentences_id_fk" FOREIGN KEY ("sentence_id") REFERENCES "public"."sentences"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sentence_lemmas" ADD CONSTRAINT "sentence_lemmas_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sentence_lemmas_entry_id_index" ON "sentence_lemmas" USING btree ("entry_id");