import type { Metadata } from "next";
import Link from "next/link";
import { getOverview } from "@/features/people/service";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Overview" };

export default async function Overview() {
  const { actor } = await requireUser("college_admin");
  const o = await getOverview(actor);
  const steps = [
    { done: !!o.year, label: "Start the academic year", href: "/college/classes" },
    { done: o.sections > 0, label: "Add classes and sections", href: "/college/classes" },
    { done: o.used > 0, label: "Upload your students", href: "/college/students/upload" },
    { done: o.teachers > 0, label: "Add teachers and what they teach", href: "/college/staff" },
  ];
  const left = steps.filter((s) => !s.done);
  return (
    <>
      <h1>{o.year ? `Academic year ${o.year}` : "Set up your college"}</h1>
      {left.length > 0 && (
        <section className="card space-y-2">
          <h2>{left.length === 1 ? "One step left" : `${left.length} steps left`}</h2>
          <ol className="space-y-1">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-3 py-1">
                <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border-2 border-brand ${s.done ? "bg-brand" : ""}`} />
                {s.done ? <span className="text-soft">{s.label} <span className="sr-only">(done)</span></span> : <Link href={s.href} className="link">{s.label}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}
      <dl className="card grid gap-4 sm:grid-cols-3">
        <div><dt className="text-soft">Students</dt><dd className="text-xl font-semibold">{o.used} <span className="text-base font-normal text-soft">of {o.max} on the {o.planName} plan</span></dd></div>
        <div><dt className="text-soft">Teachers</dt><dd className="text-xl font-semibold">{o.teachers}</dd></div>
        <div><dt className="text-soft">Sections</dt><dd className="text-xl font-semibold">{o.sections}</dd></div>
      </dl>
    </>
  );
}
