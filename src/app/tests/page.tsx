import type { Metadata } from "next";
import Link from "next/link";
import { minutes, modeName } from "@/features/tests/labels";
import { listTests } from "@/features/tests/service";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Tests" };

export default async function Tests() {
  const { actor } = await requireUser("college_admin", "teacher");
  const tests = await listTests(actor);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1>Tests</h1><Link href="/tests/new" className="btn">New test</Link></div>
      {!tests.length && <p className="card">No tests yet. Make one from an exam pattern, or start with a short chapter test.</p>}
      <ul className="space-y-3">
        {tests.map((t) => (
          <li key={t.id} className="card flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div className="min-w-0"><Link href={t.manage ? `/tests/${t.id}` : `/tests/${t.id}/marks`} className="link text-lg wrap-anywhere">{t.title}</Link>
              <p className="text-sm text-soft">{modeName[t.mode]}, {t.questions === 1 ? "1 question" : `${t.questions} questions`}, {minutes(t.durationMinutes)}{(actor.role === "college_admin" || !t.manage) && `. By ${t.authorName}`}</p></div>
            <span className="tag">{t.status === "draft" ? "Draft" : t.open ? "Open now" : t.assigned ? "Assigned" : "Not assigned"}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
