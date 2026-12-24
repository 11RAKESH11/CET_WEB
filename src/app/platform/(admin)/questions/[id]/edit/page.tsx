import type { Metadata } from "next";
import { EditPage } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Edit question" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <EditPage area="platform" params={params} />;
}
