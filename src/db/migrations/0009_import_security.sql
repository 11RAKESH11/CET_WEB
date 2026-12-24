ALTER TABLE question_batches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE question_batches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_only ON question_batches TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant());
--> statement-breakpoint
CREATE POLICY shared_only ON question_batches TO cet_platform USING (tenant_id IS NULL) WITH CHECK (tenant_id IS NULL);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON question_batches TO cet_app, cet_platform;
--> statement-breakpoint
ALTER TABLE ai_runs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_runs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A college can see what it used. Only the platform role writes, so a college cannot reset its own limit.
CREATE POLICY tenant_only ON ai_runs FOR SELECT TO cet_app USING (tenant_id = current_tenant());
--> statement-breakpoint
CREATE POLICY every_run ON ai_runs TO cet_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
GRANT SELECT ON ai_runs TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ai_runs TO cet_platform;
--> statement-breakpoint
UPDATE plans SET ai_questions = CASE id WHEN 'pilot' THEN 50 WHEN 'basic' THEN 100 WHEN 'pro' THEN 300 WHEN 'enterprise' THEN 1000 ELSE 0 END;
--> statement-breakpoint
-- Typed, imported or drafted by AI: every version must wait for review before it can be approved.
CREATE FUNCTION approve_only_after_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status <> 'in_review') THEN
    RAISE EXCEPTION 'A question version must be reviewed before it is approved' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER review_first BEFORE INSERT OR UPDATE ON question_versions FOR EACH ROW EXECUTE FUNCTION approve_only_after_review();
--> statement-breakpoint
CREATE FUNCTION live_only_if_approved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.live_version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM question_versions v WHERE v.id = NEW.live_version_id AND v.question_id = NEW.id AND v.status = 'approved') THEN
    RAISE EXCEPTION 'Only an approved version can be used in tests' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER live_approved BEFORE INSERT OR UPDATE OF live_version_id ON questions FOR EACH ROW EXECUTE FUNCTION live_only_if_approved();
