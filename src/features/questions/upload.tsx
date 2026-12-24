"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { confirmQuestions, previewQuestions, type UploadPreview } from "@/app/questions/actions";
import { QuestionView } from "@/components/question-view";
import type { ActionState } from "@/lib/action";
import { basePath, rightsText, sourceName, type Area } from "./labels";

export function UploadQuestions({ area, subjects }: { area: Area; subjects: { id: string; name: string }[] }) {
  const [subjectId, setSubject] = useState(subjects[0]!.id);
  const [source, setSource] = useState("original");
  const [preview, setPreview] = useState<UploadPreview>({});
  const [result, setResult] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const good = preview.rows?.filter((r) => !r.errors.length) ?? [];
  const bad = preview.rows?.filter((r) => r.errors.length) ?? [];
  const base = basePath[area];

  if (result.ok) {
    return (
      <div className="card space-y-3" role="status">
        <p className="text-lg">{result.ok}</p>
        <p>Tests can use them once someone approves them.</p>
        <Link href={`${base}/review`} className="btn">Review questions</Link>
      </div>
    );
  }
  return (
    <>
      <form className="card space-y-4" onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(async () => { setResult({}); setPreview(await previewQuestions(area, data)); });
      }}>
        <label className="block max-w-xs"><span className="label">Subject</span>
          <select className="input" name="subjectId" value={subjectId} onChange={(e) => { setSubject(e.target.value); setPreview({}); }}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
        <p>Use one row for each question, up to 500 in a file. Type equations between dollar signs, such as <code>$v = u + at$</code>. <a className="link" href={`${base}/template?subject=${subjectId}`}>Download the {subjects.find((s) => s.id === subjectId)!.name} template</a>, which also lists the chapter and topic names.</p>
        <p>To add pictures, upload the questions first, then edit them.</p>
        <label className="block max-w-md"><span className="label">Excel file (.xlsx)</span><input className="input py-2" type="file" name="file" accept=".xlsx" required /></label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label><span className="label">Where are they from?</span><select className="input" name="sourceType" value={source} onChange={(e) => setSource(e.target.value)}>{Object.entries(sourceName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {source !== "original" && <label><span className="label">Source and licence</span><input className="input" name="sourceDetail" maxLength={300} required /></label>}
        </div>
        <label className="flex items-start gap-3"><input type="checkbox" name="rights" required className="mt-1 size-5 shrink-0 accent-brand" />{rightsText[area].replace("this", "these questions")}</label>
        <button className="btn-quiet" disabled={pending}>{pending && !preview.rows ? "Checking…" : "Check file"}</button>
      </form>
      <div aria-live="polite">{(preview.error ?? result.error) && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{preview.error ?? result.error}</p>}</div>
      {bad.length > 0 && (
        <section className="card space-y-2">
          <h2>{bad.length === 1 ? "1 row needs fixing" : `${bad.length} rows need fixing`}</h2>
          <p>Fix these in Excel and check the file again, or add only the correct rows.</p>
          <ul className="divide-y divide-line">{bad.map((r) => <li key={r.raw.row} className="py-2"><strong>Row {r.raw.row}</strong> <span className="text-soft">{r.summary || "No question text"}</span><br /><span className="text-bad">{r.errors.join(" ")}</span></li>)}</ul>
        </section>
      )}
      {good.length > 0 && (
        <section className="card space-y-4">
          <h2>{good.length === 1 ? "1 question is ready" : `${good.length} questions are ready`}</h2>
          <ul className="divide-y divide-line">{preview.samples!.map((q, i) => <li key={i} className="py-4 first:pt-0"><QuestionView q={q} /></li>)}</ul>
          {good.length > preview.samples!.length && <p className="text-soft">and {good.length - preview.samples!.length} more</p>}
          <button className="btn" disabled={pending} onClick={() => start(async () => setResult(await confirmQuestions(area, good.map((r) => r.raw), preview.batch!)))}>{pending ? "Please wait…" : `Send ${good.length} for review`}</button>
        </section>
      )}
    </>
  );
}
