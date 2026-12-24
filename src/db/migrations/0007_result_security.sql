ALTER TABLE key_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE key_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_only ON key_changes TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant());
--> statement-breakpoint
-- Corrections can be added, never edited or removed.
GRANT SELECT, INSERT ON key_changes TO cet_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE key_changes_id_seq TO cet_app;
