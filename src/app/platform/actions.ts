"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loginIdField, nameField } from "@/features/people/fields";
import { addCollegeAdmin, createTenant, newTenantInput, setTenantPlan, setTenantStatus } from "@/features/tenants/service";
import { attempt, field, idField, parse, type ActionState } from "@/lib/action";
import { endPlatformSession, loginPlatform, verifyPlatformCode } from "@/lib/auth/service";
import { clearPlatformCookie, platformCookie, requirePlatform, setPlatformCookie } from "@/lib/auth/session";

export async function platformSignIn(_: ActionState, form: FormData): Promise<ActionState> {
  const result = await attempt(async () => {
    await setPlatformCookie(await loginPlatform({ loginId: field(form, "loginId"), password: field(form, "password").slice(0, 200) }));
    return {};
  });
  if (result.error) return result;
  redirect("/platform");
}

export async function platformCode(_: ActionState, form: FormData): Promise<ActionState> {
  const result = await attempt(async () => {
    await verifyPlatformCode(await platformCookie(), field(form, "code").replace(/\s/g, "").slice(0, 10));
    return {};
  });
  if (result.error) return result;
  redirect("/platform");
}

export async function platformSignOut() {
  await endPlatformSession(await platformCookie());
  await clearPlatformCookie();
  redirect("/platform/login");
}

export async function createCollege(_: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requirePlatform();
  return attempt(async () => {
    const input = parse(newTenantInput, Object.fromEntries(form));
    const { credentials } = await createTenant(actor, input);
    revalidatePath("/platform");
    return { ok: `${input.name} is ready. College code: ${input.code}. Give its admin the login below.`, credentials: [credentials] };
  });
}

export async function changeStatus(_: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requirePlatform();
  return attempt(async () => {
    const status = field(form, "status") === "suspended" ? "suspended" : "active";
    await setTenantStatus(actor, idField(form, "id"), status);
    revalidatePath("/platform", "layout");
    return { ok: status === "active" ? "The college can sign in again." : "The college is suspended. Everyone there has lost access." };
  });
}

export async function changePlan(_: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requirePlatform();
  return attempt(async () => {
    await setTenantPlan(actor, idField(form, "id"), field(form, "planId"));
    revalidatePath("/platform", "layout");
    return { ok: "Plan saved." };
  });
}

export async function addAdmin(_: ActionState, form: FormData): Promise<ActionState> {
  const actor = await requirePlatform();
  return attempt(async () => {
    const input = parse(z.object({ name: nameField, loginId: loginIdField }), Object.fromEntries(form));
    const made = await addCollegeAdmin(actor, idField(form, "id"), input);
    revalidatePath("/platform", "layout");
    return { ok: `${made.name} can now sign in.`, credentials: [made] };
  });
}
