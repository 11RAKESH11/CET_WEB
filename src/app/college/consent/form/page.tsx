import type { Metadata } from "next";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth/session";
import { brand } from "@/lib/brand";
import { kept, notKept } from "@/lib/privacy";

export const metadata: Metadata = { title: "Consent form" };

export default async function ConsentForm() {
  const { tenantName } = await requireUser("college_admin");
  const line = "border-b border-ink pt-6";
  return (
    <>
      <div className="no-print space-y-3"><h1>Consent form</h1><p>This is a starting point. Ask a lawyer to check the wording before you use it.</p><PrintButton /></div>
      <article className="card space-y-4 print:border-0 print:p-0">
        <h2>{tenantName}: consent for online tests</h2>
        <p>{tenantName} uses {brand} to give tests to students and to report their marks. We ask for your permission to keep the student&apos;s details there.</p>
        <div><p className="font-medium">What is kept</p><ul className="list-disc pl-5">{kept.map((k) => <li key={k}>{k}</li>)}</ul></div>
        <p>{notKept}</p>
        <p>The college&apos;s staff can see these details. The company that runs {brand} keeps them safe for the college. You can ask the college office at any time to see or correct the details, or to withdraw this permission and have them erased.</p>
        <p>I am the parent or guardian of the student named below, or I am the student and at least 18 years old. I agree to the use described above.</p>
        <div className="grid grid-cols-2 gap-x-8 gap-y-6 text-sm">{["Student's name", "Roll number and section", "Name of parent or guardian", "Relationship to the student", "Signature", "Date"].map((f) => <div key={f}><div className={line} />{f}</div>)}</div>
      </article>
    </>
  );
}
