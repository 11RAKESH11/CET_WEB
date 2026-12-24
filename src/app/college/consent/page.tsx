import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Field } from "@/components/form";
import { getConsent } from "@/features/people/consent";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { dropConsent, saveConsent, switchConsent } from "../actions";
import { TickAll } from "./tick-all";

export const metadata: Metadata = { title: "Consent" };
const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

export default async function Consent({ searchParams }: { searchParams: Promise<{ section?: string | string[] }> }) {
  const { actor } = await requireUser("college_admin");
  const { section: asked } = await searchParams;
  const c = await getConsent(actor, typeof asked === "string" && isId(asked) ? asked : undefined);
  const missing = c.total - c.recorded;
  const waiting = c.students.filter((s) => !s.signedOn);
  const done = c.students.filter((s) => s.signedOn);
  const today = new Date(new Date().getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1>Guardian consent</h1><Link className="btn-quiet" href="/college/consent/form">Print the consent form</Link></div>
      <p>Give each student the form. When it comes back signed, record it here and keep the paper. A student who is 18 or older signs for themselves.</p>
      <section className="card space-y-3">
        <p className="text-lg font-semibold">{c.recorded} of {c.total} students have consent recorded</p>
        <p>{c.required ? "Only students with recorded consent can start a test." : "Students can start tests without recorded consent."}{c.required && missing > 0 && ` ${missing} cannot start one now.`}</p>
        <ActionForm key={String(c.required)} action={switchConsent} quiet submit={c.required ? "Allow tests without consent" : "Require consent for tests"} confirm={c.required ? undefined : missing > 0 ? `${missing === 1 ? "1 student has" : `${missing} students have`} no recorded consent and will not be able to start a test. Continue?` : undefined}>
          <input type="hidden" name="required" value={c.required ? "no" : "yes"} />
        </ActionForm>
      </section>
      {!c.section ? <p className="card">Add classes and students first.</p> : (
        <>
          <form className="flex flex-wrap items-end gap-3">
            <label><span className="label">Section</span><select className="input" name="section" defaultValue={c.section.id} key={c.section.id}>{c.sections.map((s) => <option key={s.id} value={s.id}>{s.name}{s.missing ? ` (${s.missing} missing)` : ""}</option>)}</select></label>
            <button className="btn-quiet">Show</button>
          </form>
          {waiting.length > 0 && (
            <section className="card space-y-3">
              <h2>No consent yet</h2>
              <ActionForm action={saveConsent} submit="Record consent for ticked students">
                <TickAll />
                <ul className="divide-y divide-line border-y border-line">
                  {waiting.map((s) => <li key={s.id}><label className="flex min-h-11 items-center gap-3 py-1"><input type="checkbox" name="student" value={s.id} className="size-5 shrink-0 accent-brand" /><span>{s.name} <span className="text-soft">{s.loginId}</span></span></label></li>)}
                </ul>
                <div className="max-w-xs"><Field label="Date on the forms" name="signedOn" type="date" defaultValue={today} max={today} /></div>
              </ActionForm>
            </section>
          )}
          {done.length > 0 && (
            <section className="card space-y-3">
              <h2>Consent recorded</h2>
              <ul className="divide-y divide-line">
                {done.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
                    <span>{s.name} <span className="text-soft">{s.loginId}, signed {day.format(new Date(s.signedOn!))}, recorded by {s.recordedBy}</span></span>
                    <ActionForm action={dropConsent} submit="Withdraw" quiet confirm={`Remove the consent recorded for ${s.name}?`}><input type="hidden" name="userId" value={s.id} /></ActionForm>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
