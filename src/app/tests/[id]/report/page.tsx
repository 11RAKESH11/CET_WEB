import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChapterBars } from "@/components/chapter-bars";
import { ActionForm, Field, Select } from "@/components/form";
import { QuestionView } from "@/components/question-view";
import { PrintButton } from "@/components/report-parts";
import { TestNav } from "@/components/test-nav";
import { spent } from "@/features/tests/labels";
import { getReport, type QuestionReport } from "@/features/tests/results";
import { showTime } from "@/features/tests/time";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { correct } from "../../actions";

export const metadata: Metadata = { title: "Report" };
const round = (n: number) => Math.round(n * 100) / 100;

function Correct({ testId, r }: { testId: string; r: QuestionReport }) {
  const numeric = r.q.type === "numerical";
  return (
    <details className="no-print"><summary className="py-1">Correct this answer</summary><div className="mt-3">
      <ActionForm action={correct} submit="Change and mark again" quiet confirm="Change this and mark every student again? Their marks and ranks may change.">
        <input type="hidden" name="testId" value={testId} /><input type="hidden" name="questionId" value={r.id} />
        <Select label="What to do" name="action"><option value="key">Change the right answer to the one below</option><option value="everyone">Give everyone full marks</option><option value="cancel">Take the question out of the total</option></Select>
        {numeric ? (
          <div className="flex flex-wrap gap-3"><Field label="Right number" name="answer" type="number" step="any" required={false} defaultValue={r.key.answer ?? ""} /><Field label="Accept a difference of" name="tolerance" type="number" step="any" min={0} required={false} defaultValue={r.key.tolerance} /></div>
        ) : (
          <fieldset><legend className="label">Right answer{r.q.type === "single" && ". Tick two if either should be accepted"}</legend><div className="flex flex-wrap gap-5">{r.q.options.map((o, i) => <label key={o.id + r.key.correct.includes(o.id)} className="flex items-center gap-2 py-1"><input type="checkbox" name="option" value={o.id} defaultChecked={r.key.correct.includes(o.id)} className="size-5 accent-brand" />{String.fromCharCode(65 + i)}</label>)}</div></fieldset>
        )}
        <Field label="Reason" name="reason" maxLength={300} />
        <p className="text-sm text-soft">This changes only this test. Edit the question in your bank as well, so that later tests are right.</p>
      </ActionForm>
    </div></details>
  );
}

export default async function Report({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ order?: string | string[] }> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const [{ id }, { order }] = await Promise.all([params, searchParams]);
  if (!isId(id)) notFound();
  const { test, manage, summary: s, absent, questions, chapters, changes } = await getReport(actor, id).catch((e: unknown) => { if (e instanceof UserError) notFound(); throw e; });
  const numbered = questions.map((q, i) => ({ ...q, n: i + 1 }));
  const paperOrder = order === "paper";
  const list = paperOrder ? numbered : [...numbered].sort((a, b) => Number(!!a.key.rule) - Number(!!b.key.rule) || a.right - b.right || b.wrong - a.wrong);
  const what = { key: "Right answer changed", everyone: "Full marks for everyone", cancel: "Taken out of the total" };
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="wrap-anywhere">{test.title}</h1><PrintButton /></div>
      <TestNav id={id} here="report" manage={manage} />
      {!s.n ? <p className="card">Nobody has finished this test yet. The report appears after the first student submits.</p> : (
        <>
          <dl className="card grid grid-cols-2 gap-4 sm:grid-cols-5">
            {[["Average", `${round(s.average)} of ${s.most}`], ["Middle score", round(s.median)], ["Highest", s.highest], ["Lowest", s.lowest], ["Finished", `${s.n} of ${s.n + absent}`]].map(([label, value]) => <div key={label}><dt className="text-sm text-soft">{label}</dt><dd className="text-xl font-semibold tabular-nums">{value}</dd></div>)}
          </dl>
          <section className="card space-y-4"><h2>Chapters, weakest first</h2><ChapterBars rows={chapters} /></section>
          {changes.length > 0 && <section className="card space-y-2"><h2>Corrections</h2><ul className="space-y-2">{changes.map((c) => <li key={c.id}>Question {numbered.find((q) => q.id === c.questionId)?.n}: {what[c.action].toLowerCase()}. {c.reason} <span className="text-sm text-soft">{c.personName}, {showTime(c.at)}</span></li>)}</ul></section>}
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3"><h2>{paperOrder ? "Questions" : "Questions, hardest first"}</h2><a href={paperOrder ? "?" : "?order=paper"} className="link no-print py-2">{paperOrder ? "Show hardest first" : "Show in paper order"}</a></div>
            <ul className="space-y-4">
              {list.map((r) => (
                <li key={r.id} className="card space-y-3">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-6"><strong>Question {r.n}</strong><span className="text-sm">{r.key.rule ? <span className="tag">{what[r.key.rule]}</span> : <><strong>{Math.round((r.right / s.n) * 100)}%</strong> correct. {r.right} right, {r.partial > 0 && `${r.partial} part right, `}{r.wrong} wrong, {r.blank} blank. {spent(r.seconds)} each on average.</>}</span></p>
                  {r.topWrong && <p className="text-sm text-bad">Most common wrong answer: {r.topWrong.answer}, chosen by {r.topWrong.times === 1 ? "1 student" : `${r.topWrong.times} students`}.</p>}
                  <QuestionView q={{ ...r.q, correct: r.key.correct, numericAnswer: r.key.answer, tolerance: r.key.tolerance, explanation: "" }} />
                  {manage && <Correct testId={id} r={r} />}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
