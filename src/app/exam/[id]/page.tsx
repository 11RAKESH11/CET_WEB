import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getStudentTest } from "@/features/tests/attempts";
import { Exam } from "@/features/tests/exam";
import { showTime } from "@/features/tests/time";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Test" };

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("student");
  const { id } = await params;
  const t = isId(id) ? await getStudentTest(actor, id) : undefined;
  if (!t) notFound();
  const { opensAt, closesAt, title, mode, durationMinutes, state, needsCode, instructions, result } = t;
  // Rendering happens once per request, so reading the clock here is fine.
  // eslint-disable-next-line react-hooks/purity
  const opensIn = opensAt.getTime() - Date.now();
  return <Exam studentId={actor.userId} info={{ id, title, mode, durationMinutes, state, needsCode, instructions, result, opens: showTime(opensAt), closes: showTime(closesAt), opensIn }} />;
}
