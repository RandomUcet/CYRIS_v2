ALTER TABLE "internal_messages"
  ADD COLUMN IF NOT EXISTS "audience_snapshotted" boolean DEFAULT false NOT NULL;

CREATE TABLE IF NOT EXISTS "internal_message_user_deliveries" (
  "id" uuid PRIMARY KEY NOT NULL,
  "message_id" uuid NOT NULL REFERENCES "internal_messages"("id") ON DELETE CASCADE,
  "thread_id" uuid NOT NULL REFERENCES "internal_threads"("id") ON DELETE CASCADE,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "source_unit_id" uuid REFERENCES "organizational_units"("id") ON DELETE SET NULL,
  "folder" varchar(16) DEFAULT 'INBOX' NOT NULL,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "internal_message_user_deliveries_folder_chk" CHECK ("folder" IN ('INBOX', 'ARCHIVED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "internal_message_user_deliveries_msg_user_uidx"
  ON "internal_message_user_deliveries" ("message_id", "user_id");

CREATE INDEX IF NOT EXISTS "internal_message_user_deliveries_event_user_folder_idx"
  ON "internal_message_user_deliveries" ("event_id", "user_id", "folder", "read_at");

CREATE INDEX IF NOT EXISTS "internal_message_user_deliveries_thread_user_idx"
  ON "internal_message_user_deliveries" ("thread_id", "user_id");

-- Backfill per-user deliveries for existing SENT messages: direct USER recipients first,
-- then currently active UNIT members for team-addressed messages.
INSERT INTO "internal_message_user_deliveries" (
  "id", "message_id", "thread_id", "event_id", "user_id", "source_unit_id", "folder", "read_at", "created_at"
)
SELECT
  gen_random_uuid(),
  m."id",
  m."thread_id",
  m."event_id",
  r."recipient_id",
  NULL,
  r."folder",
  r."read_at",
  r."created_at"
FROM "internal_message_recipients" r
JOIN "internal_messages" m ON m."id" = r."message_id"
JOIN "users" u ON u."id" = r."recipient_id"
WHERE m."status" = 'SENT'
  AND r."recipient_type" = 'USER'
ON CONFLICT ("message_id", "user_id") DO NOTHING;

INSERT INTO "internal_message_user_deliveries" (
  "id", "message_id", "thread_id", "event_id", "user_id", "source_unit_id", "folder", "read_at", "created_at"
)
SELECT
  gen_random_uuid(),
  m."id",
  m."thread_id",
  m."event_id",
  em."user_id",
  r."recipient_id",
  r."folder",
  r."read_at",
  r."created_at"
FROM "internal_message_recipients" r
JOIN "internal_messages" m ON m."id" = r."message_id"
JOIN "membership_unit_assignments" mua ON mua."unit_id" = r."recipient_id"
JOIN "event_memberships" em ON em."id" = mua."membership_id"
  AND em."event_id" = m."event_id"
  AND em."status" = 'ACTIVE'
JOIN "users" u ON u."id" = em."user_id" AND u."status" = 'ACTIVE'
WHERE m."status" = 'SENT'
  AND r."recipient_type" = 'UNIT'
ON CONFLICT ("message_id", "user_id") DO NOTHING;

UPDATE "internal_messages"
SET "audience_snapshotted" = true
WHERE "status" = 'SENT' AND "audience_snapshotted" = false;

ALTER TABLE "outbound_email_dispatches"
  ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(128),
  ADD COLUMN IF NOT EXISTS "reconciled_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "reconciled_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "reconciliation_resolution" varchar(32),
  ADD COLUMN IF NOT EXISTS "reconciliation_note" text,
  ADD COLUMN IF NOT EXISTS "quarantined_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "quarantine_reason" varchar(120);

ALTER TABLE "outbound_email_dispatches"
  DROP CONSTRAINT IF EXISTS "outbound_email_dispatches_status_chk";

ALTER TABLE "outbound_email_dispatches"
  ADD CONSTRAINT "outbound_email_dispatches_status_chk" CHECK (
    "status" IN ('QUEUED', 'ACCEPTED', 'FAILED', 'UNKNOWN', 'QUARANTINED')
  );

ALTER TABLE "outbound_email_dispatches"
  DROP CONSTRAINT IF EXISTS "outbound_email_dispatches_reconciliation_chk";

ALTER TABLE "outbound_email_dispatches"
  ADD CONSTRAINT "outbound_email_dispatches_reconciliation_chk" CHECK (
    "reconciliation_resolution" IS NULL
    OR "reconciliation_resolution" IN ('CONFIRMED_DELIVERED', 'CONFIRMED_NOT_DELIVERED', 'DISMISSED')
  );

CREATE UNIQUE INDEX IF NOT EXISTS "outbound_email_dispatches_event_idempotency_uidx"
  ON "outbound_email_dispatches" ("event_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;
