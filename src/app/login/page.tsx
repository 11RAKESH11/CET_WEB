import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, Field } from "@/components/form";
import { EntryPage } from "@/components/shell";
import { currentSession } from "@/lib/auth/session";
import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function Login() {
  if (await currentSession()) redirect("/");
  return (
    <EntryPage title="Sign in to your college" intro="Your college gives you these details.">
      <ActionForm action={signIn} submit="Sign in">
        <Field label="College code" name="code" autoCapitalize="none" autoComplete="organization" spellCheck={false} />
        <Field label="Roll number or staff ID" name="loginId" autoCapitalize="none" autoComplete="username" spellCheck={false} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
      </ActionForm>
      <p className="mt-6 text-sm text-soft">Forgot your password? Ask your college office to reset it.</p>
    </EntryPage>
  );
}
