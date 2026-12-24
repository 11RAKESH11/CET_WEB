import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { brand } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = { title: { default: brand, template: `%s | ${brand}` }, description: "MCQ tests for schools and colleges" };
export const viewport: Viewport = { themeColor: "#0b5f5a" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection(); // the security policy in proxy.ts needs each page made for its own request
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
