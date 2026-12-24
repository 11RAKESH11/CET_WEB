import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form";
import { QuestionView } from "@/components/question-view";
import { difficulties } from "@/features/questions/input";
import { difficultyName, typeName } from "@/features/questions/labels";
import { getSyllabus, hasSharedBank, listQuestions, PAGE_SIZE } from "@/features/questions/service";
import { getTest } from "@/features/tests/service";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { add } from "../../actions";

export const metadata: Metadata = { title: "Choose questions" };

export default async function Choose({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!isId(id)) notFound();
  const { test, sections, questions } = await getTest(actor, id).catch((e: unknown) => { if (e instanceof UserError) notFound(); throw e; });
  const section = sections.find((s) => s.id === query.section);
  if (!section || test.status !== "draft") notFound();
  const scope = { area: "college" as const, actor };
  const subjects = (await getSyllabus(scope)).filter((s) => !section.subjectId || s.id === section.subjectId);
  const subject = subjects.find((s) => s.id === query.subject) ?? subjects[0];
  if (!subject) notFound();
  const chapter = subject.chapters.find((c) => c.id === query.chapter);
  const difficulty = difficulties.find((d) => d === query.difficulty);
  const shared = await hasSharedBank(scope);
  const bank = shared && query.bank === "shared" ? "shared" : "own";
  const search = typeof query.q === "string" ? query.q.slice(0, 100) : "";
  const page = Math.min(Math.max(Math.trunc(Number(query.page)) || 1, 1), 10000);
  const list = await listQuestions(scope, { bank, subjectId: subject.id, chapterId: chapter?.id, difficulty, type: section.type ?? undefined, status: "approved", search, page });
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const used = new Set(questions.map((q) => q.question?.id));
  const link = (p: number) => `?${new URLSearchParams(Object.entries({ section: section.id, bank, subject: subject.id, chapter: chapter?.id ?? "", difficulty: difficulty ?? "", q: search, page: String(p) }).filter(([, v]) => v))}`;
  const have = questions.filter((q) => q.sectionId === section.id).length;
  return (
    <>
      <div><h1>Choose questions</h1><p className="text-soft">{section.name}: {have} of {section.targetCount} chosen. <Link href={`/tests/${id}`} className="link">Back to the test</Link></p></div>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="section" value={section.id} />
        {shared && <label><span className="label">Bank</span><select className="input" name="bank" defaultValue={bank}><option value="own">Our questions</option><option value="shared">Shared bank</option></select></label>}
        {subjects.length > 1 && <label><span className="label">Subject</span><select className="input" name="subject" defaultValue={subject.id}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label className="min-w-0 max-w-full"><span className="label">Chapter</span><select key={subject.id} className="input sm:max-w-xs" name="chapter" defaultValue={chapter?.id ?? ""}><option value="">All chapters</option>{subject.chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label><span className="label">Difficulty</span><select className="input" name="difficulty" defaultValue={difficulty ?? ""}><option value="">Any</option>{difficulties.map((d) => <option key={d} value={d}>{difficultyName[d]}</option>)}</select></label>
        <label><span className="label">Words in the question</span><input className="input" type="search" name="q" defaultValue={search} /></label>
        <button className="btn-quiet">Show</button>
      </form>
      {!list.total && <p className="card">No approved questions match. Try another chapter, or <Link href="/questions" className="link">add and approve questions</Link>.</p>}
      {list.total > 0 && (
        <ActionForm action={add} submit="Add ticked questions">
          <input type="hidden" name="testId" value={id} /><input type="hidden" name="sectionId" value={section.id} />
          <ul className="space-y-3">
            {list.rows.map((q) => {
              const already = used.has(q.id);
              return (
                <li key={q.id} className="card">
                  <label className="flex items-center gap-3 text-sm text-soft">{already ? <span className="tag">In this test</span> : <input type="checkbox" name="question" value={q.id} className="size-6 shrink-0 accent-brand" />}{q.chapter}, {typeName[q.type].toLowerCase()}, {difficultyName[q.difficulty].toLowerCase()}</label>
                  <div className="mt-3"><QuestionView q={{ ...q, explanation: "" }} /></div>
                </li>
              );
            })}
          </ul>
        </ActionForm>
      )}
      {pages > 1 && <nav aria-label="Pages" className="flex items-center gap-4">{page > 1 && <Link className="link" href={link(page - 1)}>Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link className="link" href={link(page + 1)}>Next</Link>}</nav>}
    </>
  );
}
