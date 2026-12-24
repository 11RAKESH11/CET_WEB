import Link from "next/link";

/** `manage` is false for teachers who may only read the results. */
export function TestNav({ id, here, manage }: { id: string; here: "test" | "live" | "marks" | "report"; manage: boolean }) {
  const pages = [...(manage ? [["test", "", "Test"]] : []), ["live", "/live", "Live"], ["marks", "/marks", "Marks"], ["report", "/report", "Report"]] as [string, string, string][];
  return (
    <nav aria-label="This test" className="no-print flex flex-wrap gap-2">
      {pages.map(([key, path, label]) => <Link key={key} href={`/tests/${id}${path}`} aria-current={key === here ? "page" : undefined} className="rounded-md border border-line bg-white px-4 py-2 hover:border-brand aria-[current=page]:border-brand aria-[current=page]:bg-tint aria-[current=page]:font-medium">{label}</Link>)}
    </nav>
  );
}
