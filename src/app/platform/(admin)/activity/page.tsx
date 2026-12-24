import type { Metadata } from "next";
import { Activity } from "@/components/activity";
import { listPlatformAudit } from "@/features/audit/service";
import { requirePlatform } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Activity" };

export default async function PlatformActivity() {
  await requirePlatform();
  return <><h1>Platform activity</h1><Activity entries={await listPlatformAudit()} /></>;
}
