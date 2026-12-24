import type { Metadata } from "next";
import { ActionForm, Field, Select } from "@/components/form";
import { getSyllabus } from "@/features/questions/service";
import { minutes } from "@/features/tests/labels";
import { listTemplates } from "@/features/tests/service";
import { requireUser } from "@/lib/auth/session";
import { create } from "../actions";

export const metadata: Metadata = { title: "New test" };

export default async function NewTest() {
  const { actor } = await requireUser("college_admin", "teacher");
  const [templates, subjects] = await Promise.all([listTemplates(actor), getSyllabus({ area: "college", actor })]);
  return (
    <>
      <h1>New test</h1>
      <div className="card max-w-xl">
        <ActionForm action={create} submit="Create test">
          <Field label="Name" name="title" maxLength={120} hint="Students see this. For example: Electric charges, chapter test." />
          <Select label="Mode" name="mode" defaultValue="strict"><option value="strict">Strict: one attempt, you release the marks</option><option value="practice">Practice: many attempts, marks shown at once</option></Select>
          <Select label="Pattern" name="templateId" required={false}><option value="">Chapter test, my own rules</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} {t.year}, {minutes(t.durationMinutes)}{t.verified ? "" : " (not checked yet)"}</option>)}</Select>
          <Select label="Subject, for a chapter test" name="subjectId" required={false}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}{subjects.length !== 1 && <option value="">Mixed subjects</option>}</Select>
        </ActionForm>
      </div>
    </>
  );
}
