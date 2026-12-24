import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTaughtSection } from "@/features/academics/service";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Section" };

export default async function Section({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("teacher");
  const { id } = await params;
  const section = isId(id) ? await getTaughtSection(actor, id) : undefined;
  if (!section) notFound();
  return (
    <>
      <h1>{section.className} {section.name}</h1>
      {section.students.length ? (
        <table className="card block w-full text-left">
          <thead><tr><th className="py-2 pr-8">Roll number</th><th>Name</th></tr></thead>
          <tbody>{section.students.map((s) => <tr key={s.id}><td className="py-1 pr-8 font-mono">{s.loginId}</td><td>{s.name}</td></tr>)}</tbody>
        </table>
      ) : <p className="card">No students are in this section yet.</p>}
    </>
  );
}
