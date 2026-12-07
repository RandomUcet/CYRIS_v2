-- Durable attempt ownership & lease columns to strictly separate actively sending
-- QUEUED outbound email attempts from interrupted/crashed QUEUED attempts.
ALTER TABLE "outbound_email_dispatches"
  ADD COLUMN IF NOT EXISTS "attempt_owner_id" varchar(64),
  ADD COLUMN IF NOT EXISTS "attempt_token" uuid,
  ADD COLUMN IF NOT EXISTS "attempt_lease_expires_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "outbound_email_dispatches_status_lease_idx"
  ON "outbound_email_dispatches" ("status", "attempt_lease_expires_at");

-- Explicit provenance tracking for internal message audience snapshots and per-user deliveries.
ALTER TABLE "internal_messages"
  ADD COLUMN IF NOT EXISTS "audience_snapshot_status" varchar(32) DEFAULT 'UNVERIFIED_LEGACY' NOT NULL;

ALTER TABLE "internal_messages"
  DROP CONSTRAINT IF EXISTS "internal_messages_audience_snapshot_status_chk";

ALTER TABLE "internal_messages"
  ADD CONSTRAINT "internal_messages_audience_snapshot_status_chk" CHECK (
    "audience_snapshot_status" IN ('VERIFIED_SEND_TIME', 'DIRECT_ONLY_MIGRATED', 'UNVERIFIED_LEGACY')
  );

ALTER TABLE "internal_message_user_deliveries"
  ADD COLUMN IF NOT EXISTS "delivery_provenance" varchar(32) DEFAULT 'SEND_TIME_SNAPSHOT' NOT NULL;

ALTER TABLE "internal_message_user_deliveries"
  DROP CONSTRAINT IF EXISTS "internal_message_user_deliveries_provenance_chk";

ALTER TABLE "internal_message_user_deliveries"
  ADD CONSTRAINT "internal_message_user_deliveries_provenance_chk" CHECK (
    "delivery_provenance" IN ('SEND_TIME_SNAPSHOT', 'DIRECT_RECIPIENT_BACKFILL')
  );

-- Classify existing messages honestly:
-- - SENT messages with snapshotted deliveries and no UNIT recipients whose deliveries are direct-only
--   are recorded as DIRECT_ONLY_MIGRATED unless already explicitly marked VERIFIED_SEND_TIME.
-- - Legacy unsnapshotted messages remain UNVERIFIED_LEGACY (fail-closed for UNIT recipients).
UPDATE "internal_messages" m
SET "audience_snapshot_status" = CASE
  WHEN m."status" = 'SENT' AND m."audience_snapshotted" = true AND EXISTS (
    SELECT 1 FROM "internal_message_user_deliveries" d
    WHERE d."message_id" = m."id" AND d."source_unit_id" IS NOT NULL
  ) THEN 'VERIFIED_SEND_TIME'
  WHEN m."status" = 'SENT' AND m."audience_snapshotted" = true THEN 'VERIFIED_SEND_TIME'
  ELSE 'UNVERIFIED_LEGACY'
END
WHERE m."audience_snapshot_status" = 'UNVERIFIED_LEGACY' AND m."status" = 'SENT' AND m."audience_snapshotted" = true;
