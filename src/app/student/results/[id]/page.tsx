import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChapterBars } from "@/components/chapter-bars";
import { Content } from "@/components/content";
import { spent } from "@/features/tests/labels";
import { getOwnResult, type OwnResult } from "@/features/tests/results";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Result" };
const verdict = { correct: "Correct", partial: "Partly correct", wrong: "Wrong", blank: "Not answered", given: "Full marks for everyone", cancelled: "Taken out of the test" };

function Question({ r, n }: { r: OwnResult["questions"][number]; n: number }) {
  const { q, key, response, marked } = r;
  const bad = marked.status === "wrong";
  return (
    <li className="card space-y-3">
      <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><strong>Question {n}</strong><span className="text-sm"><span className={bad ? "tag-bad" : "tag"}>{verdict[marked.status]}</span> {marked.status !== "cancelled" && <strong>{marked.marks > 0 && "+"}{marked.marks} marks</strong>} <span className="text-soft">{spent(r.seconds)}</span></span></p>
      <Content text={q.stem} />
      {q.type === "numerical" ? (
        <p>Your answer: <strong>{response[0] || "none"}</strong>. Right answer: <strong>{key.answer}</strong>{key.tolerance > 0 && ` (± ${key.tolerance})`}</p>
      ) : (
        <ol className="space-y-2">
          {q.options.map((o, i) => {
            const [right, mine] = [key.correct.includes(o.id), response.includes(o.id)];
            return (
              <li key={o.id} className={`flex items-start gap-3 rounded-md border-2 p-2 ${right ? "border-brand bg-tint" : mine ? "border-bad bg-bad-tint" : "border-transparent"}`}>
                <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold ${mine ? (right ? "border-brand bg-brand text-white" : "border-bad bg-bad text-white") : "border-brand text-brand"}`}>{String.fromCharCode(65 + i)}</span>
                <div className="min-w-0 flex-1 pt-0.5"><Content text={o.text} />{(right || mine) && <p className={`text-sm font-medium ${right ? "text-brand-dark" : "text-bad"}`}>{right ? (mine ? "Your answer, correct" : "Right answer") : "Your answer"}</p>}</div>
              </li>
            );
          })}
        </ol>
      )}
      {key.explanation && <div className="border-t border-line pt-3"><p className="text-sm font-medium text-soft">Explanation</p><Content text={key.explanation} /></div>}
    </li>
  );
}

export default async function Result({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ attempt?: string | string[]; show?: string | string[] }> }) {
  const { actor } = await requireUser("student");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const r = isId(id) ? await getOwnResult(actor, id, Number(query.attempt) || undefined) : undefined;
  if (!r) notFound();
  const n = (...s: string[]) => r.questions.filter((q) => s.includes(q.marked.status)).length;
  const answered = n("correct", "partial", "wrong");
  const mistakes = query.show === "mistakes";
  const list = r.questions.map((q, i) => ({ q, n: i + 1 })).filter(({ q }) => !mistakes || ["wrong", "partial", "blank"].includes(q.marked.status));
  return (
    <>
      <div><h1 className="wrap-anywhere">{r.title}</h1><p className="text-soft"><Link href="/student" className="link">Back to my tests</Link></p></div>
      {r.attempts.length > 1 && <nav aria-label="Attempts" className="flex flex-wrap gap-2">{r.attempts.map((a) => <Link key={a.number} href={`?attempt=${a.number}`} aria-current={a.number === r.number} className="rounded-md border border-line bg-white px-4 py-2 hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-tint aria-[current=true]:font-medium">Attempt {a.number}: {a.score}</Link>)}</nav>}
      <section className="card space-y-4">
        <p className="text-3xl font-semibold tabular-nums">{r.score} <span className="text-lg font-normal text-soft">out of {r.maxScore}</span></p>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[...(r.place ? [["Rank", `${r.place.rank} of ${r.place.of}`]] : []), ["Accuracy", answered ? `${Math.round((n("correct") / answered) * 100)}%` : "–"], ["Correct", n("correct")], ["Wrong or blank", `${n("wrong", "partial")} and ${n("blank")}`]].map(([label, value]) => <div key={label}><dt className="text-sm text-soft">{label}</dt><dd className="text-xl font-semibold tabular-nums">{value}</dd></div>)}
        </dl>
      </section>
      {r.chapters.length > 0 && <section className="card space-y-4"><h2>Chapters, weakest first</h2><ChapterBars rows={r.chapters} /></section>}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3"><h2>Answers</h2><Link href={`?attempt=${r.number}${mistakes ? "" : "&show=mistakes"}`} scroll={false} className="link py-2">{mistakes ? "Show all questions" : "Show only mistakes"}</Link></div>
        {!list.length && <p className="card">No mistakes. Every answer was right.</p>}
        <ol className="space-y-4">{list.map(({ q, n: i }) => <Question key={q.q.id} r={q} n={i} />)}</ol>
      </section>
    </>
  );
}
