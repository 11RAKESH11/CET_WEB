import type { Metadata } from "next";
import { AccountActions } from "@/components/account";
import { ActionForm, Field, Select } from "@/components/form";
import { getStructure, listSubjects } from "@/features/academics/service";
import { listStaff } from "@/features/people/service";
import { roleName } from "@/lib/auth/actor";
import { requireUser } from "@/lib/auth/session";
import { dropAssignment, saveAssignment, saveStaff } from "../actions";

export const metadata: Metadata = { title: "Staff" };

export default async function Staff() {
  const { actor, tenantName, tenantCode } = await requireUser("college_admin");
  const [staff, { sections }, subjects] = await Promise.all([listStaff(actor), getStructure(actor), listSubjects(actor)]);
  return (
    <>
      <h1>Staff</h1>
      <details className="card">
        <summary className="font-medium">Add a staff member</summary>
        <div className="mt-4 max-w-md">
          <ActionForm action={saveStaff} submit="Add staff member" college={{ name: tenantName, code: tenantCode }}>
            <Field label="Full name" name="name" maxLength={100} />
            <Field label="Staff ID" name="loginId" autoCapitalize="none" maxLength={30} />
            <Select label="Role" name="role"><option value="teacher">Teacher</option><option value="college_admin">College admin (can manage everyone)</option></Select>
          </ActionForm>
        </div>
      </details>
      <ul className="space-y-3">
        {staff.map((s) => (
          <li key={s.id} className="card space-y-3">
            <div>
              <h2>{s.name} {s.status === "disabled" && <span className="tag-bad">Turned off</span>}</h2>
              <p className="text-soft">{roleName[s.role]}, staff ID {s.loginId}</p>
            </div>
            {s.role === "teacher" && !s.teaching.length && <p>Not teaching any section yet.</p>}
            {s.teaching.length > 0 && (
              <ul className="divide-y divide-line">
                {s.teaching.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>{t.subject}, {t.className} {t.sectionName}</span>
                    <ActionForm action={dropAssignment} submit="Remove" quiet><input type="hidden" name="id" value={t.id} /></ActionForm>
                  </li>
                ))}
              </ul>
            )}
            {s.id !== actor.userId && (
              <details>
                <summary className="font-medium">Manage {s.name}</summary>
                <div className="mt-3 space-y-4">
                  {s.role === "teacher" && sections.length > 0 && (
                    <div><ActionForm action={saveAssignment} submit="Assign" quiet className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="teacherId" value={s.id} />
                      <Select label="Subject" name="subjectId">{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                      <Select label="Section" name="sectionId">{sections.map((x) => <option key={x.id} value={x.id}>{x.className} {x.name}</option>)}</Select>
                    </ActionForm></div>
                  )}
                  <AccountActions user={s} college={{ name: tenantName, code: tenantCode }} />
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
