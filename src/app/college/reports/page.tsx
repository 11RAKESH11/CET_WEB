import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/report-parts";
import { getCollegeReport, share } from "@/features/tests/results";
import { showTime } from "@/features/tests/time";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Reports" };

export default async function Reports() {
  const { actor } = await requireUser("college_admin");
  const { sections, subjects, accuracy, tests } = await getCollegeReport(actor);
  const used = subjects.filter((s) => accuracy.some((a) => a.subject === s.id));
  const cell = "px-3 py-3 text-left align-top";
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h1>Reports</h1><p className="text-soft">Strict tests from this academic year. Practice tests are left out, because students can repeat them.</p></div><PrintButton /></div>
      {!used.length ? <p className="card">No results yet. They appear here when students finish a strict test.</p> : (
        <section className="space-y-3"><h2>Correct answers by section and subject</h2>
          <div className="card overflow-x-auto p-0!" tabIndex={0} role="region" aria-label="Sections and subjects">
            <table className="w-full"><thead className="border-b border-line text-sm text-soft"><tr><th scope="col" className={cell}>Section</th>{used.map((s) => <th key={s.id} scope="col" className={cell}>{s.name}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{sections.map((p) => <tr key={p.id}><th scope="row" className={`${cell} font-medium`}>{p.name}</th>{used.map((s) => { const a = accuracy.find((x) => x.sectionId === p.id && x.subject === s.id); return <td key={s.id} className={`${cell} tabular-nums`}>{a ? <><strong>{share(a)}%</strong> <span className="text-sm text-soft">of {a.right + a.wrong + a.blank}</span></> : "–"}</td>; })}</tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
      {tests.length > 0 && (
        <section className="space-y-3"><h2>Tests</h2>
          <ul className="card divide-y divide-line py-1!">
            {tests.map((t) => (
              <li key={t.testId + t.sectionId} className="flex flex-wrap items-baseline justify-between gap-x-6 py-3">
                <span className="min-w-0 wrap-anywhere"><Link href={`/tests/${t.testId}/report`} className="link">{t.title}</Link> <span className="text-sm text-soft">{sections.find((s) => s.id === t.sectionId)?.name ?? "An earlier year"}, {showTime(new Date(t.opensAt))}</span></span>
                <span className="tabular-nums">{t.percent == null ? <span className="text-soft">No results yet</span> : <>Average <strong>{Math.round(t.percent)}%</strong>, {t.n} of {t.students} took it</>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
