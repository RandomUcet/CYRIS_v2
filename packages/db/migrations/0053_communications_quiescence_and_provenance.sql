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

-- This is the first migration that records delivery provenance. Existing rows
-- cannot establish send-time membership. Supported upgrades from released
-- versions run the corrected 0052 direct-only backfill before this migration.
-- Refuse an obsolete development snapshot containing unverifiable team
-- deliveries instead of silently promoting them or deleting historical data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "internal_message_user_deliveries" d
    WHERE NOT EXISTS (
      SELECT 1 FROM "internal_message_recipients" r
      WHERE r."message_id" = d."message_id"
        AND r."event_id" = d."event_id"
        AND r."recipient_type" = 'USER'
        AND r."recipient_id" = d."user_id"
    )
  ) THEN
    RAISE EXCEPTION 'Unverified pre-0053 team deliveries: review unpublished development snapshot offline before upgrading';
  END IF;
END $$;

UPDATE "internal_message_user_deliveries"
SET "delivery_provenance" = 'DIRECT_RECIPIENT_BACKFILL';

-- A direct-only migration is not a verified send-time snapshot, including
-- mixed USER/UNIT messages with known direct recipients. Team-only legacy
-- messages remain unverified and are not exposed through current membership.
UPDATE "internal_messages" m
SET "audience_snapshot_status" = CASE
  WHEN EXISTS (
    SELECT 1 FROM "internal_message_user_deliveries" d
    WHERE d."message_id" = m."id"
      AND d."event_id" = m."event_id"
  ) THEN 'DIRECT_ONLY_MIGRATED'
  ELSE 'UNVERIFIED_LEGACY'
END
WHERE m."status" = 'SENT' AND m."audience_snapshot_status" = 'UNVERIFIED_LEGACY';
