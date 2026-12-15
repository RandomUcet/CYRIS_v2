ALTER TABLE "forensic_analyses"
  ADD COLUMN IF NOT EXISTS "intake_checklist_snapshot" jsonb;
