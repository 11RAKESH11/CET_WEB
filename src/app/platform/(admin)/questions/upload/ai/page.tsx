import type { Metadata } from "next";
import { DraftPage } from "@/features/imports/pages";

export const metadata: Metadata = { title: "Draft with AI" };

export default function Page() {
  return <DraftPage area="platform" />;
}
