import type { Metadata } from "next";
import { ReviewPage } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Review questions" };

export default function Page() {
  return <ReviewPage area="platform" />;
}
