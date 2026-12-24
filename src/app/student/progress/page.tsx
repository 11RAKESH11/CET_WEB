import type { Metadata } from "next";
import Link from "next/link";
import { ChapterBars } from "@/components/chapter-bars";
import { modeName } from "@/features/tests/labels";
import { getProgress } from "@/features/tests/results";
import { showTime } from "@/features/tests/time";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Progress" };

export default async function Progress() {
  const { actor } = await requireUser("student");
  const { tests, chapters } = await getProgress(actor);
  const groups = Map.groupBy(chapters, (c) => c.subject);
  return (
    <>
      <h1>Progress</h1>
      {!tests.length && <p className="card">Your progress appears here after you finish a practice test, or when a teacher releases marks.</p>}
      {[...groups].map(([subject, rows]) => <section key={subject} className="card space-y-4"><h2>{subject}: weakest chapters first</h2><ChapterBars rows={rows} /></section>)}
      {tests.length > 0 && (
        <section className="space-y-3"><h2>Scores over time</h2>
          <ol className="card space-y-4">
            {[...tests].reverse().map((t) => {
              const percent = t.maxScore ? Math.max(0, Math.round((t.score! / t.maxScore) * 100)) : 0;
              return (
                <li key={t.testId + t.number}>
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="min-w-0 wrap-anywhere"><Link href={`/student/results/${t.testId}?attempt=${t.number}`} className="link">{t.title}</Link> <span className="text-sm text-soft">{modeName[t.mode]}, {showTime(t.at!)}</span></span><span className="tabular-nums"><strong>{t.score}</strong> of {t.maxScore}</span></p>
                  <div aria-hidden="true" className="mt-1 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-brand" style={{ width: `${percent}%` }} /></div>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </>
  );
}
