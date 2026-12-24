import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form";
import { PrintButton } from "@/components/report-parts";
import { TestNav } from "@/components/test-nav";
import { getMarks } from "@/features/tests/results";
import { showTime } from "@/features/tests/time";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { late, release } from "../../actions";

export const metadata: Metadata = { title: "Marks" };

export default async function Marks({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const { id } = await params;
  if (!isId(id)) notFound();
  const { test, manage, rows, parts } = await getMarks(actor, id).catch((e: unknown) => { if (e instanceof UserError) notFound(); throw e; });
  const count = (state: (r: (typeof rows)[number]) => unknown) => rows.filter(state).length;
  const strict = test.mode === "strict";
  const several = parts.length > 1;
  const writing = count((r) => r.open);
  const cell = "px-3 py-3 text-left align-top";
  const ordered = [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  return (
    <>
      <div><h1 className="wrap-anywhere">{test.title}</h1><p className="text-soft">{count((r) => r.best)} finished, {writing} taking it now, {count((r) => !r.attempts)} absent so far</p></div>
      <TestNav id={id} here="marks" manage={manage} />
      {strict && (test.resultsReleasedAt
        ? <p className="card">Students can see their marks and the answers since {showTime(test.resultsReleasedAt)}.</p>
        : <div className="card no-print space-y-3"><p>Students cannot see their marks yet. Release them when everybody has finished, because students then also see the right answers.</p>{manage && <ActionForm action={release} submit="Release marks" confirm={`${writing ? `${writing === 1 ? "1 student is" : `${writing} students are`} still taking this test. ` : ""}Show every student their marks and the right answers? You cannot hide them again.`}><input type="hidden" name="testId" value={id} /></ActionForm>}</div>)}
      <div className="no-print flex flex-wrap gap-3"><a href={`/tests/${id}/marks/export`} className="btn-quiet">Download Excel</a><PrintButton /></div>
      <div className="card overflow-x-auto p-0!" tabIndex={0} role="region" aria-label="Marks table">
        <table className="w-full">
          <thead className="border-b border-line text-sm text-soft"><tr>{["Rank", "Student", "Marks", ...(several ? parts : []), "Status"].map((h, i) => <th key={i} scope="col" className={`${cell} font-medium`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {ordered.map((r) => (
              <tr key={r.id}>
                <td className={`${cell} tabular-nums`}>{r.rank ?? "–"}</td>
                <td className={cell}>{r.name}<br /><span className="text-sm text-soft">{r.loginId}, {r.section}</span></td>
                <td className={`${cell} tabular-nums`}>{r.best ? <><strong>{r.best.score}</strong> of {r.best.maxScore}</> : "–"}</td>
                {several && parts.map((p, i) => <td key={p + i} className={`${cell} tabular-nums`}>{r.parts?.[i] ?? "–"}</td>)}
                <td className={cell}>
                  <p>{r.open ? "Taking it now" : r.best ? (r.best.endedBy === "time" ? "Time ran out" : "Submitted") : "Absent"}{!strict && r.attempts > 1 && `, ${r.attempts} attempts`}</p>
                  {strict && <div className="text-sm text-soft">{!!r.best?.left && <p>Left the page {r.best.left === 1 ? "once" : `${r.best.left} times`}</p>}{!!r.best?.switched && <p>Changed device {r.best.switched === 1 ? "once" : `${r.best.switched} times`}</p>}{!!r.best?.extra && <p>{r.best.extra} extra minutes</p>}</div>}
                  {r.late.map((a) => <div key={a} className="mt-1 min-w-48 space-y-2"><p className="text-bad">Some answers arrived late or from an earlier device. They are not in the marks.</p>{manage && <ActionForm action={late} submit="Count them" quiet><input type="hidden" name="testId" value={id} /><input type="hidden" name="attemptId" value={a} /></ActionForm>}</div>)}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className={cell} colSpan={4 + parts.length}>No students yet. Assign the test to a section first.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
