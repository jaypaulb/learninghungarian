CREATE TABLE IF NOT EXISTS "user_lemma_state" (
	"user_id" uuid NOT NULL,
	"entry_id" integer NOT NULL,
	"sense_key" text DEFAULT '' NOT NULL,
	"exposures" integer DEFAULT 0 NOT NULL,
	"reveals" integer DEFAULT 0 NOT NULL,
	"marked_known_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_lemma_state_user_id_entry_id_sense_key_pk" PRIMARY KEY("user_id","entry_id","sense_key")
);
--> statement-breakpoint
ALTER TABLE "srs_items" ADD COLUMN "entry_id" integer;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_lemma_state" ADD CONSTRAINT "user_lemma_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_lemma_state" ADD CONSTRAINT "user_lemma_state_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "srs_items" ADD CONSTRAINT "srs_items_entry_id_dict_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."dict_entries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
