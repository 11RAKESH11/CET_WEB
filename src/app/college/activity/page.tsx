import type { Metadata } from "next";
import { Activity } from "@/components/activity";
import { listTenantAudit } from "@/features/audit/service";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Activity" };

export default async function CollegeActivity() {
  const { actor } = await requireUser("college_admin");
  return <><h1>Activity</h1><p className="text-soft">The latest 200 changes in your college.</p><Activity entries={await listTenantAudit(actor)} /></>;
}
