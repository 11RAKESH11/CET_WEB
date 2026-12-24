import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSyllabus } from "@/features/questions/service";
import { PatternEditor } from "@/features/tests/pattern-editor";
import { listAllTemplates } from "@/features/tests/service";
import { requirePlatform } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Exam pattern" };

export default async function Pattern({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePlatform();
  const { id } = await params;
  const found = (await listAllTemplates()).find((t) => t.id === id);
  if (!found && id !== "new") notFound();
  const subjects = (await getSyllabus({ area: "platform", actor })).map(({ id: s, name }) => ({ id: s, name }));
  return <><h1>{found ? `${found.name} ${found.year}` : "New pattern"}</h1><PatternEditor id={found?.id ?? null} start={found} subjects={subjects} thisYear={new Date().getFullYear()} /></>;
}
