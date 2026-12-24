"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { changeItem, discard, dropItem, markChecked, sendForReview } from "@/app/questions/import-actions";
import { QuestionView } from "@/components/question-view";
import { basePath, rightsText, type Area } from "@/features/questions/labels";
import type { Syllabus } from "@/features/questions/service";
import type { ActionState } from "@/lib/action";
import type { CheckedItem, ItemInput } from "./batches";

export function Waiting() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [router]);
  return <p className="card" role="status">Writing the questions, then solving each one again to check its answer. This usually takes a minute or two. You can leave this page and come back.</p>;
}

export function DiscardButton({ area, batchId, label }: { area: Area; batchId: string; label: string }) {
  const [pending, start] = useTransition();
  return <button className="btn-quiet" disabled={pending} onClick={() => { if (window.confirm(`${label}? This cannot be undone.`)) start(async () => void (await discard(area, batchId))); }}>{label}</button>;
}

export function BatchList({ area, batchId, items: saved, chapters }: { area: Area; batchId: string; items: CheckedItem[]; chapters: Syllabus[number]["chapters"] }) {
  const [state, setState] = useState<ActionState>({});
  const [rights, setRights] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [pending, start] = useTransition();
  // Shows a choice at once. If saving fails, it goes back to what is saved.
  const [items, show] = useOptimistic(saved, (all: CheckedItem[], next: { id: string; changes: Partial<ItemInput> }) => all.map((i) => (i.id === next.id ? { ...i, ...next.changes } : i)));
  const run = (work: () => Promise<ActionState>) => start(async () => setState(await work()));
  const choose = (id: string, changes: Partial<ItemInput>) => start(async () => {
    show({ id, changes });
    setState(await changeItem(area, batchId, id, changes));
  });
  const open = (i: CheckedItem) => i.notes.length + i.problems.length > 0;
  const ready = items.filter((i) => !open(i));
  const unfinished = items.length - ready.length;
  return (
    <div className="space-y-4">
      <p>{ready.length} ready{unfinished > 0 && `, ${unfinished} ${unfinished === 1 ? "needs" : "need"} attention`}.</p>
      {unfinished > 0 && ready.length > 0 && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />Show only those that need attention</label>}
      <ul className="space-y-4">
        {items.map((i, n) => (onlyOpen && !open(i) ? null : (
          <li key={i.id} id={`q-${i.id}`} className="card scroll-mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2>Question {n + 1}</h2><span className={open(i) ? "tag-bad" : "tag"}>{open(i) ? "Needs attention" : "Ready"}</span></div>
            {open(i) && (
              <div className="space-y-2 rounded-md bg-bad-tint px-3 py-2 text-bad">
                <ul className="space-y-1">{[...i.problems, ...i.notes].map((t) => <li key={t}>{t}</li>)}</ul>
                {i.notes.length > 0 && <button className="btn-quiet" disabled={pending} onClick={() => run(() => markChecked(area, batchId, i.id))}>I have checked this</button>}
              </div>
            )}
            <QuestionView q={{ ...i, numericAnswer: i.numericAnswer.trim() ? Number(i.numericAnswer) : null, tolerance: Number(i.tolerance) || 0 }} />
            <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-line pt-3">
              {i.type !== "numerical" && (
                <fieldset>
                  <legend className="label">Correct answer</legend>
                  <div className="flex flex-wrap gap-x-4">
                    {i.options.map((o, k) => (
                      <label key={o.id} className="flex min-h-11 items-center gap-1.5 font-semibold">
                        <input type={i.type === "single" ? "radio" : "checkbox"} name={`answer-${i.id}`} className="size-5 accent-brand" checked={i.correct.includes(o.id)}
                          onChange={(e) => choose(i.id, { correct: i.type === "single" ? [o.id] : e.target.checked ? [...i.correct, o.id] : i.correct.filter((c) => c !== o.id) })} />
                        {String.fromCharCode(65 + k)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <label className="min-w-0 max-w-full"><span className="label">Chapter</span>
                <select className="input sm:max-w-xs" value={i.chapterId} onChange={(e) => choose(i.id, { chapterId: e.target.value, topicId: null })}>
                  {(["I PU", "II PU"] as const).map((l) => <optgroup key={l} label={l}>{chapters.filter((c) => c.level === l).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
                </select>
              </label>
              <span className="flex gap-5">
                <a className="link min-h-11 content-center" href={`${basePath[area]}/batch/${batchId}/${i.id}`}>Edit</a>
                <button className="link min-h-11" disabled={pending} onClick={() => { if (window.confirm(`Remove question ${n + 1}? This cannot be undone.`)) run(() => dropItem(area, batchId, i.id)); }}>Remove</button>
              </span>
            </div>
          </li>
        )))}
      </ul>
      <div className="sticky bottom-0 -mx-4 space-y-3 border-t border-line bg-white px-4 py-3">
        <div aria-live="polite">
          {state.error && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{state.error}</p>}
          {state.ok && <p className="rounded-md bg-tint px-3 py-2 text-brand-dark">{state.ok}</p>}
        </div>
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-brand" checked={rights} onChange={(e) => setRights(e.target.checked)} />{rightsText[area].replace("this", "these questions")}</label>
        <button className="btn" disabled={pending || !ready.length || !rights} onClick={() => run(() => sendForReview(area, batchId, ready.map((i) => i.id), rights))}>{pending ? "Please wait…" : ready.length ? `Send ${ready.length} for review` : "Nothing is ready yet"}</button>
      </div>
    </div>
  );
}
