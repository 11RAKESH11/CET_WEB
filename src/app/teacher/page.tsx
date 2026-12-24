import type { Metadata } from "next";
import Link from "next/link";
import { getTeaching } from "@/features/academics/service";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "My sections" };

export default async function Teacher() {
  const { actor } = await requireUser("teacher");
  const teaching = await getTeaching(actor);
  return (
    <>
      <h1>My sections</h1>
      {!teaching.length && <p className="card">You have no sections this year. Your college admin assigns them.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {teaching.map((t) => (
          <li key={t.sectionId + t.subject} className="card">
            <Link href={`/teacher/sections/${t.sectionId}`} className="link text-lg">{t.className} {t.sectionName}</Link>
            <p className="text-soft">{t.subject}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
