import type { Metadata } from "next";
import { NewPage, type Query } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Write a question" };

export default function Page({ searchParams }: { searchParams: Query }) {
  return <NewPage area="platform" searchParams={searchParams} />;
}
