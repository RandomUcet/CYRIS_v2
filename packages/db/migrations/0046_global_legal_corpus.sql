CREATE TABLE "legal_corpus_snapshots" (
  "id" varchar(80) PRIMARY KEY,
  "collection" varchar(32) NOT NULL CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "source_channel" varchar(32) NOT NULL,
  "source_endpoint" text NOT NULL,
  "raw_sha256" varchar(64) NOT NULL,
  "normalized_sha256" varchar(64) NOT NULL,
  "provision_count" integer NOT NULL DEFAULT 0 CHECK ("provision_count" >= 0),
  "act_count" integer NOT NULL DEFAULT 0 CHECK ("act_count" >= 0),
  "version_count" integer NOT NULL DEFAULT 0 CHECK ("version_count" >= 0),
  "status" varchar(24) NOT NULL CHECK ("status" IN ('STAGED', 'VALIDATED', 'ACTIVE', 'ROLLED_BACK', 'REJECTED')),
  "parent_snapshot_id" varchar(80) REFERENCES "legal_corpus_snapshots"("id") ON DELETE SET NULL,
  "warnings_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "metrics_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "activated_at" timestamptz,
  "rolled_back_at" timestamptz,
  CHECK ("status" NOT IN ('VALIDATED', 'ACTIVE') OR "provision_count" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "legal_corpus_one_active_per_collection_idx"
  ON "legal_corpus_snapshots" ("collection")
  WHERE "status" = 'ACTIVE';
--> statement-breakpoint
CREATE INDEX "legal_corpus_snapshots_collection_created_idx"
  ON "legal_corpus_snapshots" ("collection", "created_at" DESC);
--> statement-breakpoint
CREATE TABLE "legal_corpus_provisions" (
  "snapshot_id" varchar(80) NOT NULL REFERENCES "legal_corpus_snapshots"("id") ON DELETE CASCADE,
  "id" uuid NOT NULL,
  "collection" varchar(32) NOT NULL CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "act" varchar(32) NOT NULL,
  "act_title" varchar(500) NOT NULL,
  "provision" varchar(100) NOT NULL,
  "heading" varchar(250) NOT NULL,
  "text" text NOT NULL CHECK (length("text") BETWEEN 20 AND 12000),
  "effective_from" date NOT NULL,
  "effective_to" date CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  "source_inclusive_effective_to" date,
  "source_url" text NOT NULL,
  "eli_uri" text NOT NULL,
  "version_uri" text NOT NULL,
  "version_type" varchar(16) NOT NULL CHECK ("version_type" IN ('KONSOL', 'VYHLZNE', 'OTHER')),
  "repealed" boolean NOT NULL DEFAULT false,
  "repeal_date" date,
  "amendment_refs_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "cross_reference_ids_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "hierarchy_path" varchar(120),
  "sort_order_hex" varchar(64),
  "sha256" varchar(64) NOT NULL,
  "source_channel" varchar(32) NOT NULL,
  "captured_at" timestamptz NOT NULL,
  "informative_notice" text NOT NULL,
  PRIMARY KEY ("snapshot_id", "id"),
  CONSTRAINT "legal_corpus_provisions_version_unique" UNIQUE ("snapshot_id", "collection", "act", "provision", "effective_from")
);
--> statement-breakpoint
CREATE INDEX "legal_corpus_provisions_effective_idx"
  ON "legal_corpus_provisions" ("snapshot_id", "collection", "effective_from", "effective_to");
--> statement-breakpoint
CREATE INDEX "legal_corpus_provisions_act_idx"
  ON "legal_corpus_provisions" ("snapshot_id", "collection", "act", "provision");
--> statement-breakpoint
CREATE INDEX "legal_corpus_provisions_fts_idx"
  ON "legal_corpus_provisions"
  USING GIN (to_tsvector('simple', "act" || ' ' || "provision" || ' ' || "heading" || ' ' || "text"));
--> statement-breakpoint
CREATE TABLE "legal_corpus_sync_jobs" (
  "id" uuid PRIMARY KEY,
  "collection" varchar(32) NOT NULL CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "channel" varchar(32) NOT NULL,
  "mode" varchar(24) NOT NULL CHECK ("mode" IN ('CORE_BOOTSTRAP', 'FULL_CORPUS', 'INCREMENTAL')),
  "status" varchar(24) NOT NULL CHECK ("status" IN ('PENDING', 'RUNNING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED')),
  "requested_acts_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "completed_acts_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "failed_acts_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "cursor_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "total_acts" integer NOT NULL DEFAULT 0 CHECK ("total_acts" >= 0),
  "completed_act_count" integer NOT NULL DEFAULT 0 CHECK ("completed_act_count" >= 0),
  "staged_provisions_count" integer NOT NULL DEFAULT 0 CHECK ("staged_provisions_count" >= 0),
  "target_snapshot_id" varchar(80) REFERENCES "legal_corpus_snapshots"("id") ON DELETE SET NULL,
  "last_error" text,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "completed_at" timestamptz
);
--> statement-breakpoint
CREATE INDEX "legal_corpus_sync_jobs_status_idx"
  ON "legal_corpus_sync_jobs" ("collection", "status", "updated_at" DESC);
--> statement-breakpoint
CREATE TABLE "legal_corpus_staged_batches" (
  "id" uuid PRIMARY KEY,
  "job_id" uuid NOT NULL REFERENCES "legal_corpus_sync_jobs"("id") ON DELETE CASCADE,
  "act" varchar(32) NOT NULL,
  "batch_index" integer NOT NULL CHECK ("batch_index" >= 0),
  "raw_sha256" varchar(64) NOT NULL,
  "raw_byte_length" bigint NOT NULL CHECK ("raw_byte_length" >= 0),
  "provision_count" integer NOT NULL CHECK ("provision_count" >= 0),
  "provisions_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "warnings_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "legal_corpus_staged_batches_job_act_idx_unique" UNIQUE ("job_id", "act", "batch_index")
);
--> statement-breakpoint
CREATE INDEX "legal_corpus_staged_batches_job_idx"
  ON "legal_corpus_staged_batches" ("job_id");
--> statement-breakpoint
CREATE TABLE "legal_corpus_sync_state" (
  "collection" varchar(32) PRIMARY KEY CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "paused" boolean NOT NULL DEFAULT false,
  "pause_reason" text,
  "active_job_id" uuid REFERENCES "legal_corpus_sync_jobs"("id") ON DELETE SET NULL,
  "lease_owner" varchar(128),
  "lease_acquired_at" timestamptz,
  "lease_expires_at" timestamptz,
  "last_success_at" timestamptz,
  "last_attempt_at" timestamptz,
  "last_error" text,
  "source_statuses_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "search_index_status" varchar(24) NOT NULL DEFAULT 'UNAVAILABLE' CHECK ("search_index_status" IN ('READY', 'DEGRADED', 'UNAVAILABLE', 'REINDEXING')),
  "search_index_synced_snapshot_id" varchar(80) REFERENCES "legal_corpus_snapshots"("id") ON DELETE SET NULL,
  "search_index_last_sync_at" timestamptz,
  "search_index_last_error" text,
  "metrics_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
