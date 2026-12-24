"use client";

import { useState, useTransition } from "react";
import { savePattern } from "@/app/platform/(admin)/patterns/actions";
import { Field, Select } from "@/components/form";
import type { TemplateSection } from "@/db/schema";
import { typeName } from "@/features/questions/labels";

type Pattern = { name: string; year: number; durationMinutes: number; verified: boolean; sections: TemplateSection[] };
const blank: TemplateSection = { name: "", subjectId: null, type: "single", count: 10, correct: 1, wrong: 0, partial: false, maxAnswers: null };

export function PatternEditor({ id, start, subjects, thisYear }: { id: string | null; start?: Pattern; subjects: { id: string; name: string }[]; thisYear: number }) {
  const [p, setP] = useState<Pattern>(start ?? { name: "", year: thisYear, durationMinutes: 60, verified: false, sections: [blank] });
  const [error, setError] = useState<string>();
  const [busy, run] = useTransition();
  const set = (i: number, changes: Partial<TemplateSection>) => setP({ ...p, sections: p.sections.map((s, n) => (n === i ? { ...s, ...changes } : s)) });
  // Kept as typed, so an empty box is not turned into 0. The server checks the numbers.
  const num = (value: string) => value as unknown as number;
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); run(async () => setError((await savePattern(id, { name: p.name, year: p.year, durationMinutes: p.durationMinutes, verified: p.verified, sections: p.sections }))?.error)); }}>
      <div className="card space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Exam" value={p.name} maxLength={60} onChange={(e) => setP({ ...p, name: e.target.value })} />
          <Field label="Year" type="number" value={p.year} onChange={(e) => setP({ ...p, year: num(e.target.value) })} />
          <Field label="Duration in minutes" type="number" value={p.durationMinutes} onChange={(e) => setP({ ...p, durationMinutes: num(e.target.value) })} />
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={p.verified} onChange={(e) => setP({ ...p, verified: e.target.checked })} />I compared this with the official bulletin</label>
      </div>
      {p.sections.map((s, i) => (
        <fieldset key={i} className="card"><legend className="sr-only">Section {i + 1}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Section name" value={s.name} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
            <Select label="Subject" required={false} value={s.subjectId ?? ""} onChange={(e) => set(i, { subjectId: e.target.value || null })}><option value="">Any subject</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Select label="Question type" required={false} value={s.type ?? ""} onChange={(e) => set(i, { type: (e.target.value || null) as TemplateSection["type"] })}><option value="">Any type</option>{Object.entries(typeName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
            <Field label="Questions" type="number" value={s.count} onChange={(e) => set(i, { count: num(e.target.value) })} />
            <Field label="Marks for a correct answer" type="number" step="0.25" value={s.correct} onChange={(e) => set(i, { correct: num(e.target.value) })} />
            <Field label="Marks taken away" type="number" step="any" value={s.wrong} onChange={(e) => set(i, { wrong: num(e.target.value) })} />
            <Field label="Answer at most (optional)" type="number" required={false} value={s.maxAnswers ?? ""} onChange={(e) => set(i, { maxAnswers: e.target.value ? num(e.target.value) : null })} />
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={s.partial} onChange={(e) => set(i, { partial: e.target.checked })} />Part marks</label>
            {p.sections.length > 1 && <button type="button" className="link py-2" onClick={() => setP({ ...p, sections: p.sections.filter((_, n) => n !== i) })}>Remove section</button>}
          </div>
        </fieldset>
      ))}
      <div aria-live="polite">{error && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{error}</p>}</div>
      <div className="flex flex-wrap gap-3"><button className="btn" disabled={busy}>Save pattern</button><button type="button" className="btn-quiet" onClick={() => setP({ ...p, sections: [...p.sections, blank] })}>Add section</button></div>
    </form>
  );
}
