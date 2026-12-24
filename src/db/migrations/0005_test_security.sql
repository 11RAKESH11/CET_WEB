-- Starting patterns from news and coaching sites. All stay marked "not checked" until compared with the official bulletin.
INSERT INTO exam_templates (name, year, duration_minutes, sections) VALUES
  ('KCET Physics', 2026, 80, '[{"name": "Physics", "subjectId": "physics", "type": "single", "count": 60, "correct": 1, "wrong": 0, "partial": false, "maxAnswers": null}]'),
  ('KCET Chemistry', 2026, 80, '[{"name": "Chemistry", "subjectId": "chemistry", "type": "single", "count": 60, "correct": 1, "wrong": 0, "partial": false, "maxAnswers": null}]'),
  ('KCET Mathematics', 2026, 80, '[{"name": "Mathematics", "subjectId": "mathematics", "type": "single", "count": 60, "correct": 1, "wrong": 0, "partial": false, "maxAnswers": null}]'),
  ('KCET Biology', 2026, 80, '[{"name": "Biology", "subjectId": "biology", "type": "single", "count": 60, "correct": 1, "wrong": 0, "partial": false, "maxAnswers": null}]'),
  ('NEET', 2026, 180, '[{"name": "Physics", "subjectId": "physics", "type": "single", "count": 45, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Chemistry", "subjectId": "chemistry", "type": "single", "count": 45, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Biology", "subjectId": "biology", "type": "single", "count": 90, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}]'),
  ('JEE Main', 2026, 180, '[{"name": "Mathematics A", "subjectId": "mathematics", "type": "single", "count": 20, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Mathematics B", "subjectId": "mathematics", "type": "numerical", "count": 5, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Physics A", "subjectId": "physics", "type": "single", "count": 20, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Physics B", "subjectId": "physics", "type": "numerical", "count": 5, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Chemistry A", "subjectId": "chemistry", "type": "single", "count": 20, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}, {"name": "Chemistry B", "subjectId": "chemistry", "type": "numerical", "count": 5, "correct": 4, "wrong": 1, "partial": false, "maxAnswers": null}]');
--> statement-breakpoint
GRANT SELECT ON exam_templates TO cet_app, cet_platform;
--> statement-breakpoint
GRANT INSERT, UPDATE ON exam_templates TO cet_platform;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tests','test_sections','test_questions','test_assignments','published_papers','paper_keys','attempts','attempt_answers','attempt_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I TO cet_app USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
  END LOOP;
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON tests, test_sections, test_questions, test_assignments TO cet_app;
--> statement-breakpoint
-- A published paper cannot be edited. Attempts, answers and events cannot be deleted.
GRANT SELECT, INSERT ON published_papers, paper_keys, attempt_events TO cet_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON attempts, attempt_answers TO cet_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE test_questions_position_seq, attempt_events_id_seq TO cet_app;
--> statement-breakpoint
-- Starting a test extends the sign-in, so it cannot run out halfway through.
GRANT UPDATE (expires_at) ON sessions TO cet_app;
--> statement-breakpoint
-- A published test keeps its shared pictures even if the college later changes plan.
DROP POLICY shared_read ON media;
--> statement-breakpoint
CREATE POLICY shared_read ON media FOR SELECT TO cet_app USING (tenant_id IS NULL AND current_tenant() IS NOT NULL);
