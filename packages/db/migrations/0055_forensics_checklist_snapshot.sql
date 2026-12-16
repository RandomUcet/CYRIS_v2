ALTER TABLE "forensic_analyses"
  ADD COLUMN IF NOT EXISTS "intake_checklist_snapshot" jsonb;
--> statement-breakpoint
ALTER TABLE "team_checklist_templates"
  DROP CONSTRAINT IF EXISTS "team_checklist_templates_kind_chk";
--> statement-breakpoint
ALTER TABLE "team_checklist_templates"
  ADD CONSTRAINT "team_checklist_templates_kind_chk"
  CHECK ("checklist_kind" IN ('EVIDENCE_COLLECTION', 'LAB_INTAKE', 'FORENSIC_INTAKE'));
