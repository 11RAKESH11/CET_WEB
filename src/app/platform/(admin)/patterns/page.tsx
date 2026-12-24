import type { Metadata } from "next";
import Link from "next/link";
import { minutes } from "@/features/tests/labels";
import { listAllTemplates } from "@/features/tests/service";
import { requirePlatform } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Exam patterns" };

export default async function Patterns() {
  await requirePlatform();
  const list = await listAllTemplates();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h1>Exam patterns</h1><p className="max-w-prose text-soft">Colleges copy these when they make a test. Compare each one with the official bulletin, then mark it as checked. Changes do not affect tests already made.</p></div><Link href="/platform/patterns/new" className="btn">New pattern</Link></div>
      <ul className="card divide-y divide-line py-1!">
        {list.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
            <span><Link href={`/platform/patterns/${t.id}`} className="link">{t.name} {t.year}</Link> <span className="text-sm text-soft">{t.sections.reduce((n, s) => n + s.count, 0)} questions, {t.sections.reduce((n, s) => n + (s.maxAnswers ?? s.count) * s.correct, 0)} marks, {minutes(t.durationMinutes)}</span></span>
            <span className={t.verified ? "tag" : "tag-bad"}>{t.verified ? "Checked" : "Not checked"}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
