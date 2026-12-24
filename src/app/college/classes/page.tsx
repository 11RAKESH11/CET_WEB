import type { Metadata } from "next";
import { ActionForm, Field } from "@/components/form";
import { getStructure } from "@/features/academics/service";
import { requireUser } from "@/lib/auth/session";
import { dropClass, dropSection, saveClass, saveSection, saveYear } from "../actions";

export const metadata: Metadata = { title: "Classes" };

export default async function Classes() {
  const { actor } = await requireUser("college_admin");
  const { year, classes, sections } = await getStructure(actor);
  if (!year) {
    return (
      <div className="max-w-xl space-y-6">
        <h1>Start your academic year</h1>
        <div className="card"><ActionForm action={saveYear} submit="Start year"><Field label="Academic year" name="name" placeholder="2026-27" maxLength={40} /></ActionForm></div>
      </div>
    );
  }
  const inline = "flex flex-wrap items-end gap-3";
  return (
    <>
      <h1>Classes, {year.name}</h1>
      {!classes.length && <p>Add your first class, such as II PU Science. Then add its sections.</p>}
      {classes.map((c) => {
        const own = sections.filter((s) => s.classId === c.id);
        return (
          <section key={c.id} className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2>{c.name}</h2>
              {!own.length && <ActionForm action={dropClass} submit="Remove class" quiet><input type="hidden" name="id" value={c.id} /></ActionForm>}
            </div>
            <ul className="divide-y divide-line">
              {own.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>Section {s.name} <span className="text-soft">({s.students} students)</span></span>
                  {!s.students && <ActionForm action={dropSection} submit={`Remove section ${s.name}`} quiet><input type="hidden" name="id" value={s.id} /></ActionForm>}
                </li>
              ))}
            </ul>
            <ActionForm action={saveSection} submit="Add section" quiet className={inline}>
              <input type="hidden" name="classId" value={c.id} />
              <Field label={`New section in ${c.name}`} name="name" maxLength={40} />
            </ActionForm>
          </section>
        );
      })}
      <section className="card"><ActionForm action={saveClass} submit="Add class" className={inline}><Field label="New class" name="name" maxLength={40} /></ActionForm></section>
      <details className="card">
        <summary className="font-medium">Start the next academic year</summary>
        <p className="my-3 max-w-prose">The new year becomes current with no classes. Everyone keeps their login, and {year.name} is kept as history. You then add classes and place students again. You cannot switch back yourself.</p>
        <ActionForm action={saveYear} submit="Start new year" quiet className={inline}><Field label="New academic year" name="name" maxLength={40} /></ActionForm>
      </details>
    </>
  );
}
