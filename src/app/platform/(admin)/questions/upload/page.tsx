import type { Metadata } from "next";
import { UploadPage } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Upload questions" };

export default function Page() {
  return <UploadPage area="platform" />;
}
