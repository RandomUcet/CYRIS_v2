CREATE TABLE IF NOT EXISTS "team_checklist_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "unit_id" uuid REFERENCES "organizational_units"("id") ON DELETE CASCADE,
  "checklist_kind" varchar(40) NOT NULL,
  "evidence_scope" varchar(32) NOT NULL DEFAULT 'ALL',
  "version" integer NOT NULL,
  "version_code" varchar(64) NOT NULL,
  "title" varchar(160) NOT NULL,
  "items" jsonb NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "team_checklist_templates_kind_chk" CHECK ("checklist_kind" IN ('EVIDENCE_COLLECTION', 'LAB_INTAKE')),
  CONSTRAINT "team_checklist_templates_scope_chk" CHECK ("evidence_scope" IN ('ALL', 'PHYSICAL', 'DIGITAL')),
  CONSTRAINT "team_checklist_templates_version_chk" CHECK ("version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "team_checklist_templates_active_scope_uidx"
  ON "team_checklist_templates" (
    "event_id",
    COALESCE("unit_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "checklist_kind",
    "evidence_scope"
  )
  WHERE "is_active" = true;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "team_checklist_templates_scope_version_uidx"
  ON "team_checklist_templates" (
    "event_id",
    COALESCE("unit_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "checklist_kind",
    "evidence_scope",
    "version"
  );
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "team_checklist_templates_event_kind_idx"
  ON "team_checklist_templates" ("event_id", "checklist_kind", "is_active");
