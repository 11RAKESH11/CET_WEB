import { randomUUID } from "node:crypto";
import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { isUniqueViolation } from "@/db/errors";
import { actOnTenant, withPlatform } from "@/db/platform";
import { plans, tenants, users } from "@/db/schema";
import type { PlatformActor } from "@/lib/auth/actor";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { UserError } from "@/lib/errors";
import { loginIdField, nameField } from "@/features/people/fields";
import { logPlatformAction } from "@/features/audit/service";

export const newTenantInput = z.object({
  name: nameField,
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,20}$/, "College code: use 3 to 20 letters, numbers or hyphens."),
  planId: z.string(),
  adminName: nameField,
  adminLoginId: loginIdField,
});

export type Credentials = { name: string; loginId: string; password: string };

export const listPlans = () => withPlatform((tx) => tx.select().from(plans).orderBy(asc(plans.sortOrder)));

export function listTenants() {
  return withPlatform(async (tx) => {
    const rows = await tx.select().from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).orderBy(asc(tenants.name));
    const counts = await tx.select({ tenantId: users.tenantId, role: users.role, total: count() }).from(users).where(eq(users.status, "active")).groupBy(users.tenantId, users.role);
    const of = (id: string, role: string) => counts.find((c) => c.tenantId === id && c.role === role)?.total ?? 0;
    return rows.map(({ tenants: t, plans: p }) => ({ ...t, plan: p, students: of(t.id, "student"), teachers: of(t.id, "teacher"), admins: of(t.id, "college_admin") }));
  });
}

export async function getTenant(id: string) {
  return (await listTenants()).find((t) => t.id === id);
}

export async function createTenant(actor: PlatformActor, input: z.infer<typeof newTenantInput>): Promise<{ id: string; credentials: Credentials }> {
  const id = randomUUID();
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  try {
    await withPlatform(async (tx) => {
      await tx.insert(tenants).values({ id, code: input.code, name: input.name, planId: input.planId });
      await actOnTenant(tx, id);
      await tx.insert(users).values({ tenantId: id, role: "college_admin", loginId: input.adminLoginId, name: input.adminName, passwordHash });
      await logPlatformAction(tx, actor, id, "college.created", { code: input.code });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Another college already uses this code.");
    throw e;
  }
  return { id, credentials: { name: input.adminName, loginId: input.adminLoginId, password } };
}

export async function setTenantStatus(actor: PlatformActor, id: string, status: "active" | "suspended") {
  await withPlatform(async (tx) => {
    const changed = await tx.update(tenants).set({ status }).where(eq(tenants.id, id)).returning({ id: tenants.id });
    if (!changed.length) throw new UserError("This college no longer exists.");
    await logPlatformAction(tx, actor, id, status === "active" ? "college.resumed" : "college.suspended");
  });
}

export async function setTenantPlan(actor: PlatformActor, id: string, planId: string) {
  await withPlatform(async (tx) => {
    const [plan] = await tx.select().from(plans).where(eq(plans.id, planId));
    if (!plan) throw new UserError("Choose a plan from the list.");
    const [row] = await tx.select({ total: count() }).from(users).where(and(eq(users.tenantId, id), eq(users.role, "student"), eq(users.status, "active")));
    if (row!.total > plan.maxStudents) throw new UserError(`This college has ${row!.total} students. ${plan.name} allows ${plan.maxStudents}.`);
    await tx.update(tenants).set({ planId }).where(eq(tenants.id, id));
    await logPlatformAction(tx, actor, id, "college.plan_changed", { plan: plan.name });
  });
}

/** Also the way back in when a college loses its only admin login. */
export async function addCollegeAdmin(actor: PlatformActor, tenantId: string, input: { name: string; loginId: string }): Promise<Credentials> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  try {
    await withPlatform(async (tx) => {
      await actOnTenant(tx, tenantId);
      await tx.insert(users).values({ tenantId, role: "college_admin", ...input, passwordHash });
      await logPlatformAction(tx, actor, tenantId, "college.admin_added", { loginId: input.loginId });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Someone in this college already uses that staff ID.");
    throw e;
  }
  return { ...input, password };
}
