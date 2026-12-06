ALTER TABLE "legal_corpus_snapshots" ADD COLUMN "activation_id" uuid DEFAULT gen_random_uuid() NOT NULL;
--> statement-breakpoint
CREATE TABLE "legal_corpus_edition_staging_plans" (
  "id" uuid PRIMARY KEY,
  "collection" varchar(32) NOT NULL UNIQUE CHECK ("collection" = 'CZ_STATUTE'),
  "base_snapshot_id" varchar(80) NOT NULL REFERENCES "legal_corpus_snapshots" ("id") ON DELETE CASCADE,
  "base_activation_id" uuid NOT NULL,
  "act" varchar(32) NOT NULL,
  "window_from" date NOT NULL,
  "window_through" date NOT NULL CHECK ("window_through" >= "window_from"),
  "header_sha256" varchar(64) NOT NULL CHECK ("header_sha256" ~ '^[0-9a-f]{64}$'),
  "request_sha256" varchar(64) NOT NULL CHECK ("request_sha256" ~ '^[0-9a-f]{64}$'),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "legal_corpus_staged_editions" (
  "plan_id" uuid NOT NULL REFERENCES "legal_corpus_edition_staging_plans" ("id") ON DELETE CASCADE,
  "version_uri" varchar(240) NOT NULL,
  "effective_from" date NOT NULL,
  "effective_to" date CHECK ("effective_to" > "effective_from"),
  "reason" varchar(24) NOT NULL CHECK ("reason" IN ('MISSING_EDITION','INTERVAL_CHANGED','CHECK_CONTENT')),
  "raw_sha256" varchar(64) CHECK ("raw_sha256" ~ '^[0-9a-f]{64}$'),
  "normalized_sha256" varchar(64) CHECK ("normalized_sha256" ~ '^[0-9a-f]{64}$'),
  "provision_count" integer CHECK ("provision_count" BETWEEN 1 AND 10000),
  "payload_bytes" integer CHECK ("payload_bytes" BETWEEN 1 AND 12582912),
  "provisions_json" jsonb,
  "verified_at" timestamptz,
  PRIMARY KEY ("plan_id", "version_uri"),
  CHECK (
    ("verified_at" IS NULL AND "raw_sha256" IS NULL AND "normalized_sha256" IS NULL
      AND "provision_count" IS NULL AND "payload_bytes" IS NULL AND "provisions_json" IS NULL)
    OR
    ("verified_at" IS NOT NULL AND "raw_sha256" IS NOT NULL AND "normalized_sha256" IS NOT NULL
      AND "provision_count" IS NOT NULL AND "payload_bytes" IS NOT NULL AND "provisions_json" IS NOT NULL
      AND jsonb_typeof("provisions_json") = 'array' AND jsonb_array_length("provisions_json") = "provision_count")
  )
);
