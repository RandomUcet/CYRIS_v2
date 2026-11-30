-- Additive, non-unique lookup indexes. Apply through the normal maintenance-window migration runner.
-- Existing rows, constraints and authorization semantics are unchanged.
CREATE INDEX "roles_event_lookup_idx" ON "roles" ("event_id");
--> statement-breakpoint
CREATE INDEX "role_assignments_user_role_idx" ON "role_assignments" ("user_id", "role_id");
--> statement-breakpoint
CREATE INDEX "role_assignments_member_role_idx" ON "role_assignments" ("membership_id", "role_id");
--> statement-breakpoint
CREATE INDEX "role_assignments_role_lookup_idx" ON "role_assignments" ("role_id");
--> statement-breakpoint
CREATE INDEX "task_event_user_created_idx" ON "operational_tasks" ("event_id", "assigned_user_id", "created_at");
--> statement-breakpoint
CREATE INDEX "task_event_unit_status_created_idx" ON "operational_tasks" ("event_id", "assigned_unit_id", "status", "created_at");
--> statement-breakpoint
CREATE INDEX "audit_event_occurred_id_idx" ON "audit_events" ("event_id", "occurred_at", "id");
