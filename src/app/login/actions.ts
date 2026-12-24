"use server";

import { redirect } from "next/navigation";
import { attempt, field, type ActionState } from "@/lib/action";
import { changePassword, endSession, loginUser } from "@/lib/auth/service";
import { clearUserCookie, currentSession, setUserCookie, userCookie } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const result = await attempt(async () => {
    const input = { code: field(form, "code"), loginId: field(form, "loginId"), password: field(form, "password") };
    if (input.password.length > 128) throw new UserError("The details do not match. Check them and try again.");
    await setUserCookie(await loginUser(input));
    return {};
  });
  if (result.error) return result;
  redirect("/");
}

export async function signOut() {
  await endSession(await userCookie());
  await clearUserCookie();
  redirect("/login");
}

export async function savePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const session = await currentSession();
  if (!session) redirect("/login");
  const result = await attempt(async () => {
    const next = field(form, "next");
    if (next !== field(form, "again")) throw new UserError("The two new passwords are different.");
    await changePassword(session.actor, await userCookie(), field(form, "current"), next);
    return {};
  });
  if (result.error) return result;
  redirect("/");
}
