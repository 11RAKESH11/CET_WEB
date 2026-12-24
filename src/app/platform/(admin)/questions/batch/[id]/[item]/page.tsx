import type { Metadata } from "next";
import { ItemPage } from "@/features/imports/pages";

export const metadata: Metadata = { title: "Edit question" };

export default function Page({ params }: { params: Promise<{ id: string; item: string }> }) {
  return <ItemPage area="platform" params={params} />;
}
