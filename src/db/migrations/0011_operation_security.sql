DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['college_settings','guardian_consents'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
  END LOOP;
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON college_settings TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON guardian_consents TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app_errors TO cet_platform;
--> statement-breakpoint
GRANT SELECT ON backup_status TO cet_platform;
--> statement-breakpoint
GRANT UPDATE (verified, new_secret) ON platform_sessions TO cet_platform;
--> statement-breakpoint
-- Sign-ins from before two-step sign-in existed.
DELETE FROM platform_sessions;
