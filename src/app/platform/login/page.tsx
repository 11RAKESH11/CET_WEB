import type { Metadata } from "next";
import { ActionForm, Field } from "@/components/form";
import { EntryPage } from "@/components/shell";
import { platformSignIn } from "../actions";

export const metadata: Metadata = { title: "Platform sign in", robots: { index: false } };

export default function PlatformLogin() {
  return (
    <EntryPage title="Platform admin" intro="For the people who run this service. Colleges sign in on their own page.">
      <ActionForm action={platformSignIn} submit="Sign in">
        <Field label="Login ID" name="loginId" autoCapitalize="none" autoComplete="username" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
      </ActionForm>
      <a href="/login" className="link mt-6 inline-block">College sign in</a>
    </EntryPage>
  );
}
