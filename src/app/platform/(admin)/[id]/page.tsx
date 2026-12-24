import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, Field, Select } from "@/components/form";
import { getTenant, listPlans } from "@/features/tenants/service";
import { isId } from "@/lib/action";
import { requirePlatform } from "@/lib/auth/session";
import { addAdmin, changePlan, changeStatus } from "../../actions";

export const metadata: Metadata = { title: "College" };

export default async function College({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatform();
  const { id } = await params;
  const tenant = isId(id) ? await getTenant(id) : undefined;
  if (!tenant) notFound();
  const suspended = tenant.status === "suspended";
  return (
    <>
      <div>
        <h1>{tenant.name} {suspended && <span className="tag-bad align-middle">Suspended</span>}</h1>
        <p className="text-soft">Code: <span className="font-mono">{tenant.code}</span>. {tenant.students} students, {tenant.teachers} teachers, {tenant.admins} admins.</p>
      </div>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <section className="card space-y-3">
          <h2>Plan</h2>
          <ActionForm action={changePlan} submit="Save plan" quiet>
            <input type="hidden" name="id" value={tenant.id} />
            <Select key={tenant.planId} label="Plan" name="planId" defaultValue={tenant.planId}>
              {(await listPlans()).map((p) => <option key={p.id} value={p.id}>{p.name}, up to {p.maxStudents} students</option>)}
            </Select>
          </ActionForm>
        </section>
        <section className="card space-y-3">
          <h2>Access</h2>
          <p>{suspended ? "Nobody at this college can sign in. Their data is kept." : "Suspending signs out everyone at this college at once. Their data is kept."}</p>
          <ActionForm action={changeStatus} submit={suspended ? "Resume college" : "Suspend college"} quiet>
            <input type="hidden" name="id" value={tenant.id} />
            <input type="hidden" name="status" value={suspended ? "active" : "suspended"} />
          </ActionForm>
        </section>
        <section className="card space-y-3">
          <h2>Add a college admin</h2>
          <p>Use this if the college loses its admin login.</p>
          <ActionForm action={addAdmin} submit="Add admin" quiet college={{ name: tenant.name, code: tenant.code }}>
            <input type="hidden" name="id" value={tenant.id} />
            <Field label="Name" name="name" />
            <Field label="Staff ID" name="loginId" autoCapitalize="none" maxLength={30} />
          </ActionForm>
        </section>
      </div>
    </>
  );
}
