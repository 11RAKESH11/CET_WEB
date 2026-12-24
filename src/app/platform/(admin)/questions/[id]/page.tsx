import type { Metadata } from "next";
import { QuestionPage } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Question" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <QuestionPage area="platform" params={params} />;
}
