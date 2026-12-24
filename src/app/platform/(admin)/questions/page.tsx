import type { Metadata } from "next";
import { BankPage, type Query } from "@/features/questions/pages";

export const metadata: Metadata = { title: "Questions" };

export default function Page({ searchParams }: { searchParams: Query }) {
  return <BankPage area="platform" searchParams={searchParams} />;
}
