import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field, Select } from "@/components/form";
import { getSyllabus } from "@/features/questions/service";
import { listExams } from "@/features/syllabus/service";
import { requirePlatform } from "@/lib/auth/session";
import { dropChapter, dropTopic, editChapter, newChapter, newTopic } from "./actions";

export const metadata: Metadata = { title: "Syllabus" };

export default async function SyllabusPage({ searchParams }: { searchParams: Promise<{ subject?: string | string[] }> }) {
  const actor = await requirePlatform();
  const [syllabus, exams, query] = await Promise.all([getSyllabus({ area: "platform", actor }), listExams(), searchParams]);
  const subject = syllabus.find((s) => s.id === query.subject) ?? syllabus[0]!;
  const inline = "flex flex-wrap items-end gap-3";
  return (
    <>
      <div><h1>Syllabus</h1><p className="max-w-prose text-soft">Every college uses this list. The exams marked on each chapter are a starting guess, so check them against the official syllabus.</p></div>
      <nav aria-label="Subjects" className="flex flex-wrap gap-2">
        {syllabus.map((s) => <Link key={s.id} href={`?subject=${s.id}`} aria-current={s.id === subject.id} className="rounded-md border border-line bg-white px-4 py-2 hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-tint aria-[current=true]:font-medium">{s.name}</Link>)}
      </nav>
      <section className="card">
        <ActionForm action={newChapter} submit="Add chapter" className={inline}>
          <input type="hidden" name="subjectId" value={subject.id} />
          <Field label={`New ${subject.name} chapter`} name="name" maxLength={100} />
          <Select label="Class" name="level"><option>I PU</option><option>II PU</option></Select>
        </ActionForm>
      </section>
      {(["I PU", "II PU"] as const).map((level) => (
        <section key={level} className="space-y-2">
          <h2>{subject.name}, {level}</h2>
          <ul className="card divide-y divide-line py-1!">
            {subject.chapters.filter((c) => c.level === level).map((c) => (
              <li key={c.id}>
                <details className="py-3">
                  <summary><span className="font-medium">{c.name}</span> <span className="text-sm text-soft">{c.topics.length === 1 ? "1 topic" : `${c.topics.length} topics`}. {c.exams.join(", ") || "No exams"}</span></summary>
                  <div className="mt-4 space-y-5 pl-4">
                    <ActionForm action={editChapter} submit="Save chapter" quiet>
                      <input type="hidden" name="id" value={c.id} />
                      <Field label="Chapter name" name="name" defaultValue={c.name} key={c.name} maxLength={100} />
                      <fieldset className="flex flex-wrap gap-4"><legend className="label">Exams</legend>{exams.map((e) => <label key={e.id + c.exams.includes(e.name)} className="flex items-center gap-2"><input type="checkbox" name="exam" value={e.id} defaultChecked={c.exams.includes(e.name)} className="size-5 accent-brand" />{e.name}</label>)}</fieldset>
                    </ActionForm>
                    <ul className="divide-y divide-line">{c.topics.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-1"><span>{t.name}</span><ActionForm action={dropTopic} submit="Remove" quiet><input type="hidden" name="id" value={t.id} /></ActionForm></li>)}</ul>
                    <ActionForm action={newTopic} submit="Add topic" quiet className={inline}><input type="hidden" name="chapterId" value={c.id} /><Field label="New topic" name="name" maxLength={100} /></ActionForm>
                    <ActionForm action={dropChapter} submit="Remove chapter" quiet confirm={`Remove ${c.name} and its topics?`}><input type="hidden" name="id" value={c.id} /></ActionForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
