import type { Metadata } from "next";
import { BatchPage } from "@/features/imports/pages";

export const metadata: Metadata = { title: "Check questions" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <BatchPage area="platform" params={params} />;
}
