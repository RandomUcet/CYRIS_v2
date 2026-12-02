-- First-class controlled disclosure grants with independent provenance and individual revocation.
-- Strictly orthogonal to independent resource_access_control grants so revoking an individual
-- court disclosure never deletes an independent grant or another active court disclosure.
CREATE TABLE "court_disclosures" (
  "id" uuid PRIMARY KEY,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "court_case_id" uuid NOT NULL REFERENCES "court_cases"("id") ON DELETE CASCADE,
  "target_resource_id" uuid NOT NULL REFERENCES "resources"("id") ON DELETE CASCADE,
  "target_resource_type" varchar(64) NOT NULL,
  "target_identifier" varchar(128) NOT NULL,
  "target_title" text NOT NULL,
  "principal_type" varchar(32) NOT NULL,
  "principal_id" uuid NOT NULL,
  "principal_label" text NOT NULL,
  "reason" text NOT NULL,
  "disclosed_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "actor_display_name" text NOT NULL,
  "actor_roles" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "actor_units" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "disclosed_at" timestamptz NOT NULL DEFAULT now(),
  "grant_audit_event_id" uuid REFERENCES "audit_events"("id") ON DELETE SET NULL,
  "revoked_at" timestamptz,
  "revoked_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "revoked_by_display_name" text,
  "revoked_actor_roles" jsonb,
  "revoked_actor_units" jsonb,
  "revocation_reason" text,
  "revoke_audit_event_id" uuid REFERENCES "audit_events"("id") ON DELETE SET NULL,
  CONSTRAINT "court_disclosures_principal_type_check" CHECK ("principal_type" IN ('USER', 'UNIT')),
  CONSTRAINT "court_disclosures_revocation_check" CHECK (
    ("revoked_at" IS NULL AND "revocation_reason" IS NULL)
    OR ("revoked_at" IS NOT NULL AND "revocation_reason" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE INDEX "court_disclosures_event_case_idx" ON "court_disclosures" ("event_id", "court_case_id", "disclosed_at" DESC);
--> statement-breakpoint
CREATE INDEX "court_disclosures_active_target_idx" ON "court_disclosures" ("target_resource_id", "principal_type", "principal_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE INDEX "court_disclosures_event_target_idx" ON "court_disclosures" ("event_id", "target_resource_id");
--> statement-breakpoint
-- Idempotent backfill of any pre-existing court.resource.disclosed audit records whose
-- court case and target resource still exist in the same exercise.
INSERT INTO "court_disclosures" (
  "id",
  "event_id",
  "court_case_id",
  "target_resource_id",
  "target_resource_type",
  "target_identifier",
  "target_title",
  "principal_type",
  "principal_id",
  "principal_label",
  "reason",
  "disclosed_by_user_id",
  "actor_display_name",
  "actor_roles",
  "actor_units",
  "disclosed_at",
  "grant_audit_event_id"
)
SELECT
  a."id",
  a."event_id",
  a."resource_id"::uuid,
  (a."metadata"->>'targetResourceId')::uuid,
  COALESCE(NULLIF(a."metadata"->>'targetResourceType', ''), r."resource_type"),
  COALESCE(NULLIF(a."metadata"->>'targetIdentifier', ''), UPPER(r."resource_type")),
  COALESCE(a."metadata"->>'targetTitle', ''),
  CASE WHEN a."metadata"->>'principalType' = 'UNIT' THEN 'UNIT' ELSE 'USER' END,
  (a."metadata"->>'principalId')::uuid,
  COALESCE(NULLIF(a."metadata"->>'principalLabel', ''), 'Recipient'),
  COALESCE(NULLIF(a."metadata"->>'reason', ''), 'Controlled disclosure'),
  a."actor_user_id",
  COALESCE(u."display_name", 'System'),
  CASE WHEN jsonb_typeof(a."metadata"->'actorRoles') = 'array' THEN a."metadata"->'actorRoles' ELSE '[]'::jsonb END,
  CASE WHEN jsonb_typeof(a."metadata"->'actorUnits') = 'array' THEN a."metadata"->'actorUnits' ELSE '[]'::jsonb END,
  a."occurred_at",
  a."id"
FROM "audit_events" a
JOIN "court_cases" cc ON cc."id"::text = a."resource_id" AND cc."event_id" = a."event_id"
JOIN "resources" r ON r."id"::text = (a."metadata"->>'targetResourceId') AND r."event_id" = a."event_id"
LEFT JOIN "users" u ON u."id" = a."actor_user_id"
WHERE a."category" = 'court'
  AND a."action" = 'court.resource.disclosed'
  AND a."resource_type" = 'court_case'
  AND a."event_id" IS NOT NULL
  AND a."resource_id" IS NOT NULL
  AND a."resource_id" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND COALESCE(a."metadata"->>'targetResourceId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND COALESCE(a."metadata"->>'principalId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
ON CONFLICT ("id") DO NOTHING;
