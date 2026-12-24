import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { ActionForm, Field } from "@/components/form";
import { EntryPage } from "@/components/shell";
import { currentPlatformStep } from "@/lib/auth/session";
import { totpLink } from "@/lib/auth/totp";
import { brand } from "@/lib/brand";
import { platformCode, platformSignOut } from "../actions";

export const metadata: Metadata = { title: "Two-step sign in", robots: { index: false } };

export default async function TwoStep() {
  const step = await currentPlatformStep();
  if (!step) redirect("/platform/login");
  if (step.actor) redirect("/platform");
  const picture = step.newSecret && (await QRCode.toDataURL(totpLink(step.newSecret, brand, step.loginId), { margin: 2, width: 220 }));
  return (
    <EntryPage title={picture ? "Set up your phone" : "Enter the code"} intro={picture ? "From now on you need your password and a code from your phone." : "Open the authenticator app on your phone."}>
      {picture && (
        <ol className="mb-6 list-decimal space-y-3 pl-5">
          <li>Install an authenticator app, such as Google Authenticator or Microsoft Authenticator.</li>
          <li>Scan this picture with it.
            {/* eslint-disable-next-line @next/next/no-img-element -- made here, so there is nothing to optimise */}
            <img src={picture} alt="QR code for the authenticator app" width={220} height={220} className="mt-2 rounded-md border border-line" />
            <details className="mt-2"><summary>I cannot scan it</summary><p className="mt-1">Type this key into the app: <span className="font-mono wrap-anywhere">{step.newSecret!.match(/.{4}/g)!.join(" ")}</span></p></details>
          </li>
          <li>Enter the 6-digit code that the app shows.</li>
        </ol>
      )}
      <ActionForm action={platformCode} submit="Continue"><Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus={!picture} maxLength={7} /></ActionForm>
      <form action={platformSignOut} className="mt-6"><button className="link">Sign in as someone else</button></form>
    </EntryPage>
  );
}
