import type { Metadata } from "next";
import { ActionForm, Field, Select } from "@/components/form";
import { listPlans } from "@/features/tenants/service";
import { requirePlatform } from "@/lib/auth/session";
import { createCollege } from "../../actions";

export const metadata: Metadata = { title: "Add college" };

export default async function NewCollege() {
  await requirePlatform();
  const plans = await listPlans();
  return (
    <div className="max-w-xl space-y-6">
      <h1>Add college</h1>
      <div className="card">
        <ActionForm action={createCollege} submit="Add college">
          <Field label="College name" name="name" />
          <Field label="College code" name="code" autoCapitalize="none" spellCheck={false} maxLength={20} hint="Everyone at the college types this to sign in. Keep it short. It cannot be changed later." />
          <Select label="Plan" name="planId">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}, up to {p.maxStudents} students</option>)}</Select>
          <Field label="College admin's name" name="adminName" />
          <Field label="College admin's staff ID" name="adminLoginId" autoCapitalize="none" spellCheck={false} maxLength={30} />
        </ActionForm>
      </div>
    </div>
  );
}
