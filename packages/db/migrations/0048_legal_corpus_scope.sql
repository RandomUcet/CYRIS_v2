ALTER TABLE "legal_corpus_snapshots" ADD COLUMN "scope_date" date;
--> statement-breakpoint
ALTER TABLE "legal_corpus_sync_jobs" ADD COLUMN "scope_date" date;
--> statement-breakpoint
ALTER TABLE "legal_corpus_sync_jobs" DROP CONSTRAINT "legal_corpus_sync_jobs_mode_check";
--> statement-breakpoint
ALTER TABLE "legal_corpus_sync_jobs" ADD CONSTRAINT "legal_corpus_sync_jobs_mode_check"
  CHECK ("mode" IN ('CORE_BOOTSTRAP','FULL_CORPUS','INCREMENTAL','DATED_BOOTSTRAP'));
--> statement-breakpoint
ALTER TABLE "legal_corpus_sync_jobs" ADD CONSTRAINT "legal_corpus_sync_jobs_dated_scope_check"
  CHECK (("mode" = 'DATED_BOOTSTRAP') = ("scope_date" IS NOT NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX "legal_corpus_one_dated_bootstrap_idx" ON "legal_corpus_sync_jobs" ("collection")
  WHERE "mode" = 'DATED_BOOTSTRAP' AND "status" IN ('PENDING','RUNNING','PAUSED','FAILED');
