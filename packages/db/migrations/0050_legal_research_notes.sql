CREATE TABLE IF NOT EXISTS "legal_research_notes" (
  "id" uuid PRIMARY KEY NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "author_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" varchar(200) NOT NULL,
  "question" text,
  "as_of" date NOT NULL,
  "body" text NOT NULL,
  "citations_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "target_type" varchar(32),
  "target_id" uuid,
  "attached_at" timestamp with time zone,
  "attached_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "legal_research_notes_target_pairing_chk" CHECK (
    ("target_type" IS NULL AND "target_id" IS NULL)
    OR ("target_type" IN ('COURT_CASE', 'INVESTIGATION_CASE') AND "target_id" IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS "legal_research_notes_event_updated_idx"
  ON "legal_research_notes" ("event_id", "updated_at");

CREATE INDEX IF NOT EXISTS "legal_research_notes_event_author_idx"
  ON "legal_research_notes" ("event_id", "author_user_id");

CREATE INDEX IF NOT EXISTS "legal_research_notes_event_target_idx"
  ON "legal_research_notes" ("event_id", "target_type", "target_id");
