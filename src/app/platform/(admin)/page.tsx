import type { Metadata } from "next";
import Link from "next/link";
import { listTenants } from "@/features/tenants/service";
import { requirePlatform } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Colleges" };

export default async function Colleges() {
  await requirePlatform();
  const tenants = await listTenants();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Colleges</h1>
        <Link href="/platform/new" className="btn">Add college</Link>
      </div>
      {!tenants.length && <p className="card">No colleges yet. Add the first one to give its admin a login.</p>}
      <ul className="space-y-3">
        {tenants.map((t) => (
          <li key={t.id} className="card flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div>
              <Link href={`/platform/${t.id}`} className="link text-lg">{t.name}</Link>
              <p className="text-soft">Code: <span className="font-mono">{t.code}</span></p>
            </div>
            <p>{t.plan.name}: {t.students} of {t.plan.maxStudents} students, {t.teachers} teachers {t.status === "suspended" && <span className="tag-bad ml-2">Suspended</span>}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
