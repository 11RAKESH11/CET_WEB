import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut, savePassword } from "@/app/login/actions";
import { ActionForm, Field } from "@/components/form";
import { EntryPage } from "@/components/shell";
import { currentSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePassword() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const first = session.mustChangePassword;
  return (
    <EntryPage title={first ? "Choose your own password" : "Change password"} intro={first ? "You need to replace the password you were given before you continue." : "This signs you out on your other devices."}>
      <ActionForm action={savePassword} submit="Save password">
        <Field label={first ? "Password you were given" : "Current password"} name="current" type="password" autoComplete="current-password" />
        <Field label="New password" name="next" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters. Do not include your roll number or staff ID." />
        <Field label="New password again" name="again" type="password" minLength={8} autoComplete="new-password" />
      </ActionForm>
      {/* A plain link would loop back here while the password is still temporary. */}
      <div className="mt-4">{first ? <form action={signOut}><button className="link py-2">Sign out</button></form> : <Link href="/" className="link">Cancel</Link>}</div>
    </EntryPage>
  );
}
