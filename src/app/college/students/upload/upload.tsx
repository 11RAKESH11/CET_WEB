"use client";

import { useState, useTransition } from "react";
import { Slips } from "@/components/slips";
import type { ActionState } from "@/lib/action";
import { confirmUpload, previewUpload, type PreviewRow } from "../../actions";

export function Upload({ college, sections }: { college: { name: string; code: string }; sections: string[] }) {
  const [rows, setRows] = useState<PreviewRow[]>();
  const [result, setResult] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const good = rows?.filter((r) => !r.errors.length) ?? [];
  const bad = rows?.filter((r) => r.errors.length) ?? [];

  if (result.credentials) {
    return (
      <div className="space-y-4">
        <p className="no-print text-lg" role="status">{result.ok}</p>
        <Slips college={college} people={result.credentials} />
      </div>
    );
  }
  const place = (r: PreviewRow) => `${r.loginId || "no roll number"}, ${r.className} ${r.sectionName}`;
  return (
    <>
      <section className="card space-y-4">
        <p>Use one row for each student, up to 1,000 in a file. <a className="link" href="/college/students/template">Download the template</a></p>
        <details><summary className="font-medium">Class and section names you can use</summary><ul className="mt-2 list-disc pl-5">{sections.map((s) => <li key={s}>{s}</li>)}</ul></details>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            start(async () => {
              const next = await previewUpload(data);
              setRows(next.rows);
              setResult({ error: next.error });
            });
          }}
        >
          <label><span className="label">Excel file (.xlsx)</span><input className="input py-2" type="file" name="file" accept=".xlsx" required /></label>
          <button className="btn-quiet" disabled={pending}>{pending && !rows ? "Checking…" : "Check file"}</button>
        </form>
      </section>
      <div aria-live="polite">{result.error && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{result.error}</p>}</div>
      {bad.length > 0 && (
        <section className="card space-y-2">
          <h2>{bad.length === 1 ? "1 row needs fixing" : `${bad.length} rows need fixing`}</h2>
          <p>Fix these in Excel and check the file again, or add only the correct rows.</p>
          <ul className="divide-y divide-line">
            {bad.map((r) => <li key={r.row} className="py-2"><strong>Row {r.row}</strong> {r.name} <span className="text-soft">({place(r)})</span><br /><span className="text-bad">{r.errors.join(" ")}</span></li>)}
          </ul>
        </section>
      )}
      {good.length > 0 && (
        <section className="card space-y-3">
          <h2>{good.length === 1 ? "1 student is ready" : `${good.length} students are ready`}</h2>
          <ul className="divide-y divide-line">{good.slice(0, 10).map((r) => <li key={r.row} className="py-1">{r.name} <span className="text-soft">({place(r)})</span></li>)}</ul>
          {good.length > 10 && <p className="text-soft">and {good.length - 10} more</p>}
          <button className="btn" disabled={pending} onClick={() => start(async () => setResult(await confirmUpload(good.map(({ row, loginId, name, className, sectionName }) => ({ row, loginId, name, className, sectionName })))))}>
            {pending ? "Please wait…" : `Add ${good.length === 1 ? "1 student" : `${good.length} students`}`}
          </button>
        </section>
      )}
    </>
  );
}
