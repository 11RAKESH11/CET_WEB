import type { Metadata } from "next";
import Link from "next/link";
import { getOwnEnrolment } from "@/features/academics/service";
import { listStudentTests, type StudentTest } from "@/features/tests/attempts";
import { minutes, modeName } from "@/features/tests/labels";
import { Leftovers } from "@/features/tests/leftovers";
import { showTime } from "@/features/tests/time";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Home" };

function Test({ t }: { t: StudentTest }) {
  const now = t.state === "open" || t.state === "in_progress";
  return (
    <li className="card flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <p className="text-lg font-medium wrap-anywhere">{t.title}</p>
        <p className="text-soft">{modeName[t.mode]}, {minutes(t.durationMinutes)}. {now ? `Closes ${showTime(t.closesAt)}` : t.state === "upcoming" ? `Opens ${showTime(t.opensAt)}` : `Closed ${showTime(t.closesAt)}`}</p>
        {t.result && <p>{t.attempts > 1 ? "Best score" : "Score"}: <strong>{t.result.score}</strong> of {t.result.maxScore}. <Link href={`/student/results/${t.id}`} className="link">See answers</Link></p>}
        {t.waitingForResult && <p>Submitted. Your teacher will release the marks.</p>}
        {t.state === "missed" && <p>You did not take this test.</p>}
      </div>
      {/* A full page load, so the offline worker can look after the exam page. */}
      {(now || t.state === "upcoming") && <a href={`/exam/${t.id}`} className={now ? "btn" : "btn-quiet"}>{t.state === "in_progress" ? "Continue" : t.state === "upcoming" ? "Open waiting page" : t.attempts ? "Practise again" : "Open"}</a>}
    </li>
  );
}

export default async function Student() {
  const { actor } = await requireUser("student");
  const [place, tests] = await Promise.all([getOwnEnrolment(actor), listStudentTests(actor)]);
  const groups = [
    ["Open now", tests.filter((t) => t.state === "open" || t.state === "in_progress")],
    ["Coming up", tests.filter((t) => t.state === "upcoming")],
    ["Finished", tests.filter((t) => t.state === "done" || t.state === "missed").reverse()],
  ] as const;
  return (
    <>
      <Leftovers studentId={actor.userId} />
      <div><h1>Hello, {actor.name}</h1><p className="text-soft">{place ? `${place.className} ${place.sectionName}, ${place.year}` : "You are not in a section this year. Ask your college office."}</p></div>
      {!tests.length && <section className="card"><h2>Tests</h2><p className="mt-1">You have no tests yet. They will appear here when a teacher assigns one.</p></section>}
      {groups.map(([title, list]) => list.length > 0 && <section key={title} className="space-y-3"><h2>{title}</h2><ul className="space-y-3">{list.map((t) => <Test key={t.id} t={t} />)}</ul></section>)}
    </>
  );
}
