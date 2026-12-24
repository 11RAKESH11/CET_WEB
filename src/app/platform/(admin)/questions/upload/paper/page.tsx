import type { Metadata } from "next";
import { PaperPage } from "@/features/imports/pages";

export const metadata: Metadata = { title: "Import a paper" };

export default function Page() {
  return <PaperPage area="platform" />;
}
