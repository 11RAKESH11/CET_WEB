UPDATE plans SET shared_bank = false WHERE id = 'basic';
--> statement-breakpoint
INSERT INTO exams (id, name) VALUES ('kcet', 'KCET'), ('neet', 'NEET'), ('jee-main', 'JEE Main');
--> statement-breakpoint
GRANT SELECT ON chapters, topics, exams, exam_chapters TO cet_app, cet_platform;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON chapters, topics, exam_chapters TO cet_platform;
--> statement-breakpoint
GRANT SELECT ON subjects TO cet_platform;
--> statement-breakpoint
ALTER TABLE questions
  ADD CONSTRAINT questions_latest_fk FOREIGN KEY (latest_version_id) REFERENCES question_versions (id) ON DELETE SET NULL,
  ADD CONSTRAINT questions_live_fk FOREIGN KEY (live_version_id) REFERENCES question_versions (id),
  ADD CONSTRAINT questions_live_tenant_fk FOREIGN KEY (tenant_id, live_version_id) REFERENCES question_versions (tenant_id, id),
  -- Nothing becomes usable in a test, in any bank, until someone has confirmed the right to use it.
  ADD CONSTRAINT questions_live_needs_rights CHECK (live_version_id IS NULL OR rights_confirmed_by IS NOT NULL);
--> statement-breakpoint
CREATE FUNCTION shared_bank_allowed() RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT EXISTS (SELECT 1 FROM tenants t JOIN plans p ON p.id = t.plan_id WHERE t.id = current_tenant() AND p.shared_bank) $$;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['questions','question_versions','question_texts','answer_keys','media'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
    EXECUTE format('CREATE POLICY shared_only ON %I TO cet_platform USING (tenant_id IS NULL) WITH CHECK (tenant_id IS NULL)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO cet_app, cet_platform', t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY shared_read ON questions FOR SELECT TO cet_app
  USING (tenant_id IS NULL AND live_version_id IS NOT NULL AND NOT archived AND shared_bank_allowed());
--> statement-breakpoint
CREATE POLICY shared_read ON question_versions FOR SELECT TO cet_app
  USING (tenant_id IS NULL AND status = 'approved' AND shared_bank_allowed());
--> statement-breakpoint
CREATE POLICY shared_read ON question_texts FOR SELECT TO cet_app
  USING (tenant_id IS NULL AND EXISTS (SELECT 1 FROM question_versions v WHERE v.id = version_id));
--> statement-breakpoint
CREATE POLICY shared_read ON answer_keys FOR SELECT TO cet_app
  USING (tenant_id IS NULL AND EXISTS (SELECT 1 FROM question_versions v WHERE v.id = version_id));
--> statement-breakpoint
CREATE POLICY shared_read ON media FOR SELECT TO cet_app USING (tenant_id IS NULL AND shared_bank_allowed());
--> statement-breakpoint
CREATE FUNCTION keep_approved_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'approved' THEN
    RAISE EXCEPTION 'An approved question version cannot change' USING ERRCODE = '42501';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER keep_approved BEFORE UPDATE OR DELETE ON question_versions FOR EACH ROW EXECUTE FUNCTION keep_approved_version();
--> statement-breakpoint
CREATE FUNCTION keep_approved_content() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid := CASE TG_OP WHEN 'INSERT' THEN NEW.version_id ELSE OLD.version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM question_versions WHERE id = target AND status = 'approved') THEN
    RAISE EXCEPTION 'An approved question version cannot change' USING ERRCODE = '42501';
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER keep_approved BEFORE INSERT OR UPDATE OR DELETE ON question_texts FOR EACH ROW EXECUTE FUNCTION keep_approved_content();
--> statement-breakpoint
CREATE TRIGGER keep_approved BEFORE INSERT OR UPDATE OR DELETE ON answer_keys FOR EACH ROW EXECUTE FUNCTION keep_approved_content();
