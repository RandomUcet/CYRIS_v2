CREATE TABLE IF NOT EXISTS "analysis_report_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "analysis_type" varchar(32) NOT NULL,
  "analysis_id" uuid NOT NULL REFERENCES "resources"("id") ON DELETE CASCADE,
  "revision_number" integer NOT NULL,
  "status" varchar(32) NOT NULL DEFAULT 'ACTIVE',
  "approved_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "approved_at" timestamptz NOT NULL,
  "revoked_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "revoked_at" timestamptz,
  "revocation_reason" text,
  "snapshot" jsonb NOT NULL,
  "legacy_untracked" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "analysis_report_revisions_type_chk" CHECK ("analysis_type" IN ('lab_analysis', 'forensic_analysis')),
  CONSTRAINT "analysis_report_revisions_status_chk" CHECK ("status" IN ('ACTIVE', 'SUPERSEDED', 'REVOKED')),
  CONSTRAINT "analysis_report_revisions_number_chk" CHECK ("revision_number" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "analysis_report_revisions_number_uidx"
  ON "analysis_report_revisions" ("analysis_type", "analysis_id", "revision_number");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "analysis_report_revisions_active_uidx"
  ON "analysis_report_revisions" ("analysis_type", "analysis_id")
  WHERE "status" = 'ACTIVE';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analysis_report_revisions_lookup_idx"
  ON "analysis_report_revisions" ("event_id", "analysis_type", "analysis_id", "revision_number" DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "analysis_report_receipts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "revision_id" uuid NOT NULL REFERENCES "analysis_report_revisions"("id") ON DELETE CASCADE,
  "analysis_type" varchar(32) NOT NULL,
  "analysis_id" uuid NOT NULL REFERENCES "resources"("id") ON DELETE CASCADE,
  "acknowledged_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "acknowledged_at" timestamptz NOT NULL DEFAULT now(),
  "note" text,
  CONSTRAINT "analysis_report_receipts_type_chk" CHECK ("analysis_type" IN ('lab_analysis', 'forensic_analysis'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "analysis_report_receipts_revision_uidx"
  ON "analysis_report_receipts" ("revision_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analysis_report_receipts_analysis_idx"
  ON "analysis_report_receipts" ("event_id", "analysis_type", "analysis_id");
--> statement-breakpoint
ALTER TABLE "court_requests"
  ADD COLUMN IF NOT EXISTS "linked_revision_id" uuid REFERENCES "analysis_report_revisions"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "court_request_updates"
  ADD COLUMN IF NOT EXISTS "linked_revision_id" uuid REFERENCES "analysis_report_revisions"("id") ON DELETE SET NULL;
--> statement-breakpoint
INSERT INTO "analysis_report_revisions" (
  "event_id", "analysis_type", "analysis_id", "revision_number", "status",
  "approved_by_user_id", "approved_at", "snapshot", "legacy_untracked", "created_at"
)
SELECT
  r."event_id",
  'lab_analysis',
  la."id",
  1,
  'ACTIVE',
  NULL,
  COALESCE(la."approved_at", la."updated_at"),
  jsonb_build_object(
    'analysisType', 'lab_analysis',
    'analysisNumber', la."analysis_number",
    'kind', la."analysis_type",
    'method', la."method",
    'findings', la."findings",
    'conclusion', la."conclusion",
    'approvedAt', COALESCE(la."approved_at", la."updated_at")
  ),
  true,
  COALESCE(la."approved_at", la."updated_at")
FROM "lab_analyses" la
INNER JOIN "resources" r ON r."id" = la."id"
WHERE la."status" = 'APPROVED' AND la."approved_at" IS NOT NULL
ON CONFLICT ("analysis_type", "analysis_id", "revision_number") DO NOTHING;
--> statement-breakpoint
INSERT INTO "analysis_report_revisions" (
  "event_id", "analysis_type", "analysis_id", "revision_number", "status",
  "approved_by_user_id", "approved_at", "snapshot", "legacy_untracked", "created_at"
)
SELECT
  fa."event_id",
  'forensic_analysis',
  fa."id",
  1,
  'ACTIVE',
  NULL,
  COALESCE(fa."approved_at", fa."updated_at"),
  jsonb_build_object(
    'analysisType', 'forensic_analysis',
    'analysisNumber', fa."analysis_number",
    'kind', fa."analysis_type",
    'methodology', fa."methodology",
    'findings', fa."findings",
    'conclusion', fa."conclusion",
    'approvedAt', COALESCE(fa."approved_at", fa."updated_at")
  ),
  true,
  COALESCE(fa."approved_at", fa."updated_at")
FROM "forensic_analyses" fa
WHERE fa."status" = 'APPROVED' AND fa."approved_at" IS NOT NULL
ON CONFLICT ("analysis_type", "analysis_id", "revision_number") DO NOTHING;
--> statement-breakpoint
UPDATE "court_requests" cr
SET "linked_revision_id" = rev."id"
FROM "analysis_report_revisions" rev
WHERE cr."linked_revision_id" IS NULL
  AND cr."linked_resource_id" = rev."analysis_id"
  AND cr."event_id" = rev."event_id"
  AND rev."status" = 'ACTIVE'
  AND rev."legacy_untracked" = true;
--> statement-breakpoint
UPDATE "court_request_updates" cru
SET "linked_revision_id" = rev."id"
FROM "court_requests" cr, "analysis_report_revisions" rev
WHERE cru."request_id" = cr."id"
  AND rev."analysis_id" = cru."linked_resource_id"
  AND rev."event_id" = cr."event_id"
  AND rev."status" = 'ACTIVE'
  AND rev."legacy_untracked" = true
  AND cru."linked_revision_id" IS NULL
  AND cru."linked_resource_id" IS NOT NULL;
