import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Field, Select } from "@/components/form";
import { TestNav } from "@/components/test-nav";
import { QuestionView } from "@/components/question-view";
import { difficultyName, typeName } from "@/features/questions/labels";
import { getCoverage, getSyllabus } from "@/features/questions/service";
import { kindText, minutes, modeName, rulesText } from "@/features/tests/labels";
import { getTest, type TestDetail } from "@/features/tests/service";
import { inputTime, showTime } from "@/features/tests/time";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { assign, auto, dropQuestion, dropSection, publish, remove, retime, section as saveSection, settings, unassign } from "../actions";

export const metadata: Metadata = { title: "Test" };

const Tick = ({ name, label, on, value }: { name: string; label: string; on?: boolean; value?: string }) => (
  <label key={String(on)} className="flex items-center gap-2 py-1"><input type="checkbox" name={name} value={value} defaultChecked={on} className="size-5 shrink-0 accent-brand" />{label}</label>
);
type Section = TestDetail["sections"][number];

function SectionForm({ testId, section: s, subjects }: { testId: string; section?: Section; subjects: TestDetail["subjects"] }) {
  return (
    <ActionForm action={saveSection} submit={s ? "Save section" : "Add section"} quiet>
      <input type="hidden" name="testId" value={testId} /><input type="hidden" name="sectionId" value={s?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Section name" name="name" maxLength={60} defaultValue={s?.name} />
        <Field label="Number of questions" name="count" type="number" min={1} max={300} defaultValue={s?.targetCount ?? 10} />
        <Select key={`s${s?.subjectId}`} label="Subject" name="subjectId" required={false} defaultValue={s?.subjectId ?? ""}><option value="">Any subject</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        <Select key={`t${s?.type}`} label="Question type" name="type" required={false} defaultValue={s?.type ?? ""}><option value="">Any type</option>{Object.entries(typeName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Field label="Marks for a correct answer" name="correct" type="number" step="0.25" min={0.25} max={100} defaultValue={s?.correct ?? 1} />
        <Field label="Marks taken away for a wrong answer" name="wrong" type="number" step="any" min={0} max={100} defaultValue={s?.wrong ?? 0} />
        <Field label="Answer at most (optional)" name="maxAnswers" type="number" min={1} max={300} required={false} defaultValue={s?.maxAnswers ?? ""} hint="For sections such as “answer any 5 of 10”." />
      </div>
      <Tick name="partial" label="Give 1 mark for each right option when a multiple-correct answer is incomplete" on={s?.partial} />
    </ActionForm>
  );
}

export default async function TestPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const { id } = await params;
  if (!isId(id)) notFound();
  const found = await getTest(actor, id).catch((e: unknown) => { if (e instanceof UserError) notFound(); throw e; });
  const { test, sections, questions, assignments, assignable, subjects } = found;
  const draft = test.status === "draft";
  const scope = { area: "college" as const, actor };
  const [syllabus, coverage] = draft ? await Promise.all([getSyllabus(scope), getCoverage(scope)]) : [[], undefined];
  const total = sections.reduce((n, s) => n + Math.min(s.maxAnswers ?? 1e9, questions.filter((q) => q.sectionId === s.id).length) * s.correct, 0);
  const short = sections.filter((s) => questions.filter((q) => q.sectionId === s.id).length !== s.targetCount);
  const hidden = <input type="hidden" name="testId" value={id} />;
  const free = assignable.filter((s) => !assignments.some((a) => a.sectionId === s.id));
  // Rendering happens once per request, so reading the clock here is fine.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="wrap-anywhere">{test.title}</h1><p className="text-soft">{modeName[test.mode]}, {questions.length === 1 ? "1 question" : `${questions.length} questions`}, {total} marks, {minutes(test.durationMinutes)}</p></div>
        {draft ? (
          <ActionForm action={publish} submit="Publish" confirm={`Publish this test? Its paper cannot change afterwards.${short.length ? ` ${short.map((s) => s.name).join(", ")} ${short.length === 1 ? "does" : "do"} not have the planned number of questions.` : ""}`}>{hidden}</ActionForm>
        ) : null}
      </div>
      {!draft && <TestNav id={id} here="test" manage />}

      {!draft && (
        <section className="space-y-3">
          <h2>Assigned to</h2>
          {test.accessCode && <p className="card">Access code: <strong className="font-mono text-lg">{test.accessCode}</strong>. Read it out when students are seated.</p>}
          {!assignments.length && <p className="card">Nobody yet. Choose sections and times below.</p>}
          <ul className="space-y-3">
            {assignments.map((a) => (
              <li key={a.id} className="card">
                <p><strong>{a.name}</strong>: {showTime(a.opensAt)} to {showTime(a.closesAt)}</p>
                <details className="mt-2"><summary className="py-1">Change times or remove</summary>
                  <div className="mt-3 space-y-4">
                    <ActionForm action={retime} submit="Change times" quiet className="flex flex-wrap items-end gap-3">{hidden}<input type="hidden" name="assignmentId" value={a.id} />
                      <Field label="Opens" name="opensAt" type="datetime-local" defaultValue={inputTime(a.opensAt)} /><Field label="Closes" name="closesAt" type="datetime-local" defaultValue={inputTime(a.closesAt)} />
                    </ActionForm>
                    <ActionForm action={unassign} submit="Remove section" quiet>{hidden}<input type="hidden" name="assignmentId" value={a.id} /></ActionForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          {free.length > 0 ? (
            <div className="card">
              <ActionForm action={assign} submit="Assign">{hidden}
                <fieldset><legend className="label">Sections</legend><div className="grid gap-x-6 sm:grid-cols-2">{free.map((s) => <Tick key={s.id} name="section" value={s.id} label={s.name} />)}</div></fieldset>
                <div className="flex flex-wrap gap-4">
                  <Field label="Opens" name="opensAt" type="datetime-local" defaultValue={inputTime(new Date(now))} />
                  <Field label="Closes" name="closesAt" type="datetime-local" defaultValue={inputTime(new Date(now + Math.max(test.durationMinutes * 2, 1440) * 60_000))} />
                </div>
                <p className="text-sm text-soft">Indian time. The test ends for everyone at the closing time, so students who start late get less time.</p>
              </ActionForm>
            </div>
          ) : !assignments.length && <p className="text-soft">You have no sections this year.</p>}
        </section>
      )}

      {draft && (
        <details className="card">
          <summary className="font-semibold">Settings</summary>
          <div className="mt-4">
            <ActionForm action={settings} submit="Save settings" quiet>{hidden}
              <Field label="Name" name="title" maxLength={120} defaultValue={test.title} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Select key={test.mode} label="Mode" name="mode" defaultValue={test.mode}><option value="strict">Strict: one attempt, you release the marks</option><option value="practice">Practice: many attempts, marks shown at once</option></Select>
                <Field label="Duration in minutes" name="durationMinutes" type="number" min={1} max={600} defaultValue={test.durationMinutes} />
              </div>
              <label className="block"><span className="label">Instructions (optional)</span><textarea className="input py-2" name="instructions" rows={3} maxLength={3000} defaultValue={test.instructions} /></label>
              <div><Tick name="shuffleQuestions" label="Give each student a different question order" on={test.shuffleQuestions} /><Tick name="shuffleOptions" label="Give each student a different option order" on={test.shuffleOptions} /></div>
              <Field label="Access code (optional, strict only)" name="accessCode" required={false} maxLength={20} defaultValue={test.accessCode} hint="Students must type it to start. Useful in a college lab." />
            </ActionForm>
          </div>
        </details>
      )}

      {sections.map((s) => {
        const list = questions.filter((q) => q.sectionId === s.id);
        const scopeSubjects = syllabus.filter((x) => !s.subjectId || x.id === s.subjectId);
        return (
          <section key={s.id} className="card space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2>{s.name}</h2><p className="text-sm text-soft">{kindText(s.type, subjects.find((x) => x.id === s.subjectId)?.name ?? s.subjectId ?? undefined)}. {rulesText(s)}</p></div>
              <span className={list.length === s.targetCount ? "tag" : "tag-bad"}>{draft ? `${list.length} of ${s.targetCount} questions` : list.length === 1 ? "1 question" : `${list.length} questions`}</span>
            </div>
            {draft && (
              <>
                {scopeSubjects.length ? <Link href={`/tests/${id}/choose?section=${s.id}`} className="btn-quiet">Choose questions</Link> : <p className="text-soft">You do not teach this subject. A college admin can fill this section.</p>}
                {scopeSubjects.length > 0 && (
                  <details><summary className="py-1">Pick questions for me</summary>
                    <div className="mt-3"><ActionForm action={auto} submit="Add questions" quiet>{hidden}<input type="hidden" name="sectionId" value={s.id} />
                      <fieldset className="max-h-72 overflow-y-auto rounded-md border border-line p-3"><legend className="label">Chapters (approved questions)</legend>
                        {scopeSubjects.map((x) => <div key={x.id} className="grid gap-x-6 sm:grid-cols-2">{scopeSubjects.length > 1 && <p className="font-medium sm:col-span-2">{x.name}</p>}{x.chapters.map((c) => { const n = coverage?.get(c.id); return <Tick key={c.id} name="chapter" value={c.id} label={`${c.name} (${(n?.approved ?? 0) + (n?.shared ?? 0)})`} />; })}</div>)}
                      </fieldset>
                      <div className="grid grid-cols-3 gap-3">{(["easy", "medium", "hard"] as const).map((l) => <Field key={l} label={difficultyName[l]} name={l} type="number" min={0} max={300} defaultValue={0} />)}</div>
                    </ActionForm></div>
                  </details>
                )}
                <details><summary className="py-1">Change section</summary><div className="mt-3 space-y-4"><SectionForm testId={id} section={s} subjects={subjects} />{sections.length > 1 && <ActionForm action={dropSection} submit="Remove section" quiet confirm={`Remove ${s.name} and its questions from this test?`}>{hidden}<input type="hidden" name="sectionId" value={s.id} /></ActionForm>}</div></details>
              </>
            )}
            <ol className="divide-y divide-line">
              {list.map(({ id: link, question: q }, i) => (
                <li key={link} className="space-y-2 py-4">
                  <div className="flex items-center justify-between gap-3 text-sm text-soft"><span>{i + 1}. {q ? `${q.chapter}, ${typeName[q.type].toLowerCase()}, ${difficultyName[q.difficulty].toLowerCase()}` : "This question can no longer be used."}</span>
                    {draft && <ActionForm action={dropQuestion} submit="Remove" quiet>{hidden}<input type="hidden" name="linkId" value={link} /></ActionForm>}</div>
                  {q && <QuestionView q={{ ...q, explanation: "" }} />}
                </li>
              ))}
            </ol>
          </section>
        );
      })}

      {draft && <details className="card"><summary className="font-semibold">Add a section</summary><div className="mt-4"><SectionForm testId={id} subjects={subjects} /></div></details>}
      <ActionForm action={remove} submit="Delete test" quiet confirm={`Delete ${test.title}? This cannot be undone.`}>{hidden}</ActionForm>
    </>
  );
}
