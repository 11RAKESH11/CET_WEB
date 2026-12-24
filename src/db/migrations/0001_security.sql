-- Row-level security. cet_app serves colleges, cet_platform serves platform admins.
-- Any new table with a tenant_id needs the same treatment; tests/unit/isolation.test.ts enforces it.
CREATE FUNCTION current_tenant() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
--> statement-breakpoint
REVOKE ALL ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO cet_app, cet_platform;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','sessions','academic_years','classes','sections','enrolments','teacher_assignments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Users are disabled, never deleted, so results and logs keep their owner.
GRANT SELECT, INSERT, UPDATE ON users TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON sessions TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON academic_years, classes, sections, enrolments, teacher_assignments TO cet_app;
--> statement-breakpoint
GRANT SELECT ON plans, subjects, tenants TO cet_app;
--> statement-breakpoint
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY own_tenant ON tenants FOR SELECT TO cet_app
  USING (id = current_tenant() OR code = nullif(current_setting('app.login_code', true), ''));
--> statement-breakpoint
CREATE POLICY platform_all ON tenants TO cet_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON tenants TO cet_platform;
--> statement-breakpoint
GRANT SELECT ON plans TO cet_platform;
--> statement-breakpoint
GRANT SELECT, UPDATE ON platform_admins TO cet_platform;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON platform_sessions TO cet_platform;
--> statement-breakpoint
-- The platform can count people and add a college admin, but cannot read names or logins.
GRANT SELECT (tenant_id, role, status), INSERT ON users TO cet_platform;
--> statement-breakpoint
CREATE POLICY platform_count ON users FOR SELECT TO cet_platform USING (true);
--> statement-breakpoint
CREATE POLICY platform_add_admin ON users FOR INSERT TO cet_platform
  WITH CHECK (tenant_id = current_tenant() AND role = 'college_admin');
--> statement-breakpoint
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_read ON audit_logs FOR SELECT TO cet_app USING (tenant_id = current_tenant());
--> statement-breakpoint
CREATE POLICY tenant_write ON audit_logs FOR INSERT TO cet_app
  WITH CHECK (tenant_id = current_tenant() AND actor_type = 'user');
--> statement-breakpoint
CREATE POLICY platform_own ON audit_logs TO cet_platform
  USING (actor_type = 'platform') WITH CHECK (actor_type = 'platform');
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_logs TO cet_app, cet_platform;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE audit_logs_id_seq TO cet_app, cet_platform;
--> statement-breakpoint
INSERT INTO plans (id, name, max_students, sort_order) VALUES
  ('pilot', 'Pilot', 50, 1), ('basic', 'Basic', 500, 2), ('pro', 'Pro', 2000, 3), ('enterprise', 'Enterprise', 10000, 4);
--> statement-breakpoint
INSERT INTO subjects (id, name) VALUES
  ('physics', 'Physics'), ('chemistry', 'Chemistry'), ('mathematics', 'Mathematics'), ('biology', 'Biology');
