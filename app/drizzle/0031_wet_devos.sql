CREATE TABLE IF NOT EXISTS "dict_audio" (
	"entry_id" integer PRIMARY KEY NOT NULL,
	"audio_id" text NOT NULL,
	"source" text NOT NULL,
	"author" text,
	"licence" text,
	"source_url" text,
	CONSTRAINT "dict_audio_credit" CHECK ("dict_audio"."source" = 'tts' or ("dict_audio"."source" = 'commons' and coalesce("dict_audio"."author", '') <> '' and coalesce("dict_audio"."licence", '') <> '' and coalesce("dict_audio"."source_url", '') <> ''))
);
--> statement-breakpoint
ALTER TABLE "sentences" ADD COLUMN "audio_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "dict_audio" ADD CONSTRAINT "dict_audio_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
