-- A dispatch reserves an evidence item without changing its current holder.
CREATE TABLE "evidence_custody_dispatches" (
  "id" uuid PRIMARY KEY,
  "evidence_id" uuid NOT NULL REFERENCES "evidence"("id") ON DELETE CASCADE,
  "dispatched_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "dispatched_at" timestamptz NOT NULL DEFAULT now(),
  "from_holder_type" varchar(32) NOT NULL,
  "from_holder_id" varchar(64) NOT NULL,
  "to_holder_type" varchar(32) NOT NULL,
  "to_holder_id" uuid NOT NULL,
  "reason" text NOT NULL,
  "notes" text,
  "status" varchar(16) NOT NULL DEFAULT 'PENDING',
  "resolved_by_user_id" uuid REFERENCES "users"("id") ON DELETE RESTRICT,
  "resolved_at" timestamptz,
  CONSTRAINT "evidence_custody_dispatch_recipient_check" CHECK ("to_holder_type" IN ('USER','UNIT')),
  CONSTRAINT "evidence_custody_dispatch_resolution_check" CHECK (
    ("status"='PENDING' AND "resolved_at" IS NULL AND "resolved_by_user_id" IS NULL)
    OR ("status" IN ('ACCEPTED','CANCELLED') AND "resolved_at" IS NOT NULL AND "resolved_by_user_id" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_custody_dispatch_pending_unique" ON "evidence_custody_dispatches" ("evidence_id") WHERE "status"='PENDING';
--> statement-breakpoint
CREATE INDEX "evidence_custody_dispatch_history_idx" ON "evidence_custody_dispatches" ("evidence_id","dispatched_at");
