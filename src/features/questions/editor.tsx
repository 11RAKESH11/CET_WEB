"use client";

import { useDeferredValue, useEffect, useRef, useState, useTransition } from "react";
import { changeItem } from "@/app/questions/import-actions";
import { saveQuestion, uploadImage } from "@/app/questions/actions";
import { QuestionView } from "@/components/question-view";
import { basePath, difficultyName, rightsText, sourceName, typeName, type Area } from "./labels";
import type { QuestionInput } from "./input";
import type { Syllabus } from "./service";

type Form = Omit<QuestionInput, "numericAnswer" | "tolerance"> & { numericAnswer: string; tolerance: string };
export type Existing = { id: string; versionId: string; revision: number; form: Form; approved: boolean };

const blank = (subjectId: string, chapterId: string): Form => ({
  subjectId, chapterId, topicId: null, difficulty: "medium", type: "single", stem: "", options: ["a", "b", "c", "d"].map((id) => ({ id, text: "" })), correct: [],
  numericAnswer: "", tolerance: "0", explanation: "", sourceType: "original", sourceDetail: "", rightsConfirmed: false,
});

/** The cursor lands between the two parts. Selected text goes there too. */
const symbols: [label: string, name: string, before: string, after?: string][] = [
  ["x²", "Power", "^{", "}"], ["x₂", "Subscript", "_{", "}"], ["a⁄b", "Fraction", "\\frac{", "}{ }"], ["√", "Square root", "\\sqrt{", "}"], ["vec", "Vector", "\\vec{", "}"],
  ["×", "Multiply", "\\times "], ["±", "Plus or minus", "\\pm "], ["≤", "Less than or equal", "\\le "], ["≥", "Greater than or equal", "\\ge "], ["≠", "Not equal", "\\ne "], ["→", "Arrow", "\\to "], ["°", "Degree", "^\\circ "],
  ["π", "Pi", "\\pi "], ["θ", "Theta", "\\theta "], ["λ", "Lambda", "\\lambda "], ["μ", "Mu", "\\mu "], ["Ω", "Omega", "\\Omega "], ["Δ", "Delta", "\\Delta "], ["∞", "Infinity", "\\infty "],
  ["∫", "Integral", "\\int "], ["∑", "Sum", "\\sum "], ["H₂O", "Chemical formula", "\\ce{", "}"],
];

/** `waiting` is a question from an import that is not in the bank yet. Its source was given for the whole file. */
export type Waiting = { batchId: string; itemId: string; form: Form };

export function Editor({ area, syllabus, existing, waiting, start }: { area: Area; syllabus: Syllabus; existing?: Existing; waiting?: Waiting; start?: { subjectId?: string; chapterId?: string } }) {
  const [form, setForm] = useState<Form>(existing?.form ?? waiting?.form ?? blank(start?.subjectId ?? syllabus[0]!.id, start?.chapterId ?? ""));
  const [error, setError] = useState<string>();
  const [pending, run] = useTransition();
  const [dirty, setDirty] = useState(false);
  const focused = useRef<{ box: HTMLTextAreaElement; set: (text: string) => void }>(null);
  const errorBox = useRef<HTMLParagraphElement>(null);
  const shown = useDeferredValue(form);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup function.
    errorBox.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const set = (changes: Partial<Form>) => { setForm((f) => ({ ...f, ...changes })); setDirty(true); setError(undefined); };
  const setOption = (id: string, text: string) => setForm((f) => ({ ...f, options: f.options.map((o) => (o.id === id ? { ...o, text } : o)) }));
  const subject = syllabus.find((s) => s.id === form.subjectId);
  const chapter = subject?.chapters.find((c) => c.id === form.chapterId);

  function insert(before: string, after = "", math = true) {
    const target = focused.current;
    if (!target?.box.isConnected) return setError("Click in the question, an option or the explanation first. Then choose a symbol.");
    const { box } = target;
    let [from, to] = [box.selectionStart, box.selectionEnd];
    const inside = (box.value.slice(0, from).replace(/\\\$/g, "").match(/\$/g)?.length ?? 0) % 2 === 1;
    if (inside && !math) {
      // A picture cannot sit inside an equation, so put it after the closing $.
      const close = box.value.indexOf("$", from);
      from = to = close < 0 ? box.value.length : close + 1;
    }
    const [open, close] = math && !inside ? [`$${before}`, `${after.trimEnd() || ""}$`] : [before, after];
    const selected = box.value.slice(from, to);
    target.set(box.value.slice(0, from) + open + selected + close + box.value.slice(to));
    setDirty(true);
    setError(undefined);
    const cursor = from + open.length + selected.length;
    requestAnimationFrame(() => { box.focus(); box.setSelectionRange(cursor, cursor); });
  }

  function addPicture(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    input.value = "";
    run(async () => {
      const result = await uploadImage(area, data);
      if (result.error) setError(result.error);
      else insert(`\n\n![Picture](media:${result.id})\n\n`, "", false);
    });
  }

  function save(submit: boolean) {
    if (waiting) {
      const { chapterId, topicId, difficulty, type, stem, options, correct, numericAnswer, tolerance, explanation } = form;
      return run(async () => {
        setError(undefined);
        setDirty(false);
        const result = await changeItem(area, waiting.batchId, waiting.itemId, { chapterId, topicId, difficulty, type, stem, options, correct, numericAnswer, tolerance, explanation }, true);
        if (result?.error) { setError(result.error); setDirty(true); }
      });
    }
    const numeric = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));
    const input = { ...form, numericAnswer: numeric(form.numericAnswer), tolerance: form.tolerance.trim() ? numeric(form.tolerance) : 0 };
    run(async () => {
      setError(undefined);
      setDirty(false);
      const result = await saveQuestion(area, existing ? { id: existing.id, versionId: existing.versionId, revision: existing.revision } : null, input, submit);
      if (result?.error) { setError(result.error); setDirty(true); }
    });
  }

  const textBox = (label: string, value: string, change: (text: string) => void, rows: number, hidden = false) => (
    <label className="block min-w-0 grow">
      <span className={hidden ? "sr-only" : "label"}>{label}</span>
      <textarea className="input scroll-mt-44 py-2" rows={rows} value={value} onChange={(e) => { change(e.target.value); setDirty(true); setError(undefined); }} onFocus={(e) => { focused.current = { box: e.currentTarget, set: change }; }} />
    </label>
  );

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
      <form className="min-w-0 space-y-6" onSubmit={(e) => { e.preventDefault(); save(true); }}>
        <section className="card grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label><span className="label">Subject</span>
            <select className="input" disabled={!!waiting} value={form.subjectId} onChange={(e) => set({ subjectId: e.target.value, chapterId: "", topicId: null })}>{syllabus.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label><span className="label">Chapter</span>
            <select className="input" required value={form.chapterId} onChange={(e) => set({ chapterId: e.target.value, topicId: null })}>
              <option value="" disabled>Choose a chapter</option>
              {(["I PU", "II PU"] as const).map((l) => <optgroup key={l} label={l}>{subject?.chapters.filter((c) => c.level === l).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
            </select>
          </label>
          <label><span className="label">Topic (optional)</span>
            <select className="input" disabled={!chapter} value={form.topicId ?? ""} onChange={(e) => set({ topicId: e.target.value || null })}><option value="">No topic</option>{chapter?.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </label>
          <label><span className="label">Difficulty</span>
            <select className="input" value={form.difficulty} onChange={(e) => set({ difficulty: e.target.value as Form["difficulty"] })}>{Object.entries(difficultyName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label><span className="label">Type</span>
            <select className="input" value={form.type} onChange={(e) => set({ type: e.target.value as Form["type"], correct: [], options: form.options.length ? form.options : blank("", "").options })}>{Object.entries(typeName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
        </section>

        <section className="card space-y-4">
          <div className="sticky top-0 z-10 -mx-1 space-y-2 border-b border-line bg-white px-1 py-2">
            <div role="group" aria-label="Insert a symbol" className="flex gap-1 overflow-x-auto pb-1 sm:flex-wrap">
              {symbols.map(([label, name, before, after]) => (
                <button key={name} type="button" title={name} aria-label={name} onClick={() => insert(before, after)} className="min-h-10 min-w-10 shrink-0 rounded border border-line px-2 hover:border-brand">{label}</button>
              ))}
              <label className="relative flex min-h-10 shrink-0 cursor-pointer items-center rounded border border-line px-3 font-medium focus-within:outline-3 focus-within:outline-brand hover:border-brand">
                Add picture<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => addPicture(e.currentTarget)} />
              </label>
            </div>
          </div>
          {textBox("Question", form.stem, (stem) => setForm((f) => ({ ...f, stem })), 4)}
          {form.type === "numerical" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label><span className="label">Answer</span><input className="input" inputMode="text" value={form.numericAnswer} onChange={(e) => set({ numericAnswer: e.target.value })} /></label>
              <label><span className="label">Tolerance (accept ±)</span><input className="input" value={form.tolerance} onChange={(e) => set({ tolerance: e.target.value })} /></label>
            </div>
          ) : (
            <fieldset className="space-y-3">
              <legend className="label">Options. Mark the correct {form.type === "single" ? "one" : "ones"}.</legend>
              {form.options.map((o, i) => {
                const letter = String.fromCharCode(65 + i);
                return (
                  <div key={o.id} className="flex items-start gap-2">
                    <label className="flex min-h-11 items-center gap-2 font-semibold">
                      <input type={form.type === "single" ? "radio" : "checkbox"} name="correct" className="size-5 accent-brand" aria-label={`Option ${letter} is correct`} checked={form.correct.includes(o.id)}
                        onChange={(e) => set({ correct: form.type === "single" ? [o.id] : e.target.checked ? [...form.correct, o.id] : form.correct.filter((c) => c !== o.id) })} />
                      {letter}
                    </label>
                    {textBox(`Option ${letter}`, o.text, (text) => setOption(o.id, text), 1, true)}
                    {form.options.length > 2 && <button type="button" className="link min-h-11 shrink-0" aria-label={`Remove option ${letter}`} onClick={() => set({ options: form.options.filter((x) => x.id !== o.id), correct: form.correct.filter((c) => c !== o.id) })}>Remove</button>}
                  </div>
                );
              })}
              {form.options.length < 6 && <button type="button" className="btn-quiet" onClick={() => set({ options: [...form.options, { id: "abcdef".split("").find((id) => !form.options.some((o) => o.id === id))!, text: "" }] })}>Add option</button>}
            </fieldset>
          )}
          {textBox("Explanation (students see this after the test)", form.explanation, (explanation) => setForm((f) => ({ ...f, explanation })), 3)}
          <details className="text-sm"><summary>Typing equations yourself</summary><p className="mt-1">Put LaTeX between dollar signs: <code>$E = mc^2$</code>. For chemistry, use <code>{"$\\ce{H2SO4}$"}</code>. For a money amount, type <code>\$</code>.</p></details>
        </section>

        {!waiting && <section className="card space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label><span className="label">Where is it from?</span>
              <select className="input" value={form.sourceType} onChange={(e) => set({ sourceType: e.target.value as Form["sourceType"], rightsConfirmed: false })}>{Object.entries(sourceName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            {form.sourceType !== "original" && <label><span className="label">Source and licence</span><input className="input" maxLength={300} value={form.sourceDetail} onChange={(e) => set({ sourceDetail: e.target.value })} /></label>}
          </div>
          <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 shrink-0 accent-brand" checked={form.rightsConfirmed} onChange={(e) => set({ rightsConfirmed: e.target.checked })} />{rightsText[area]}</label>
        </section>}

        {error && <p ref={errorBox} role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-bad">{error}</p>}
        {existing?.approved && <p>The approved version stays in use until this change is approved.</p>}
        <div className="flex flex-wrap gap-3">
          <button className="btn" disabled={pending}>{pending ? "Please wait…" : waiting ? "Save" : "Send for review"}</button>
          {!waiting && <button type="button" className="btn-quiet" disabled={pending} onClick={() => save(false)}>Save as draft</button>}
          <a className="btn-quiet" href={waiting ? `${basePath[area]}/batch/${waiting.batchId}` : existing ? `${basePath[area]}/${existing.id}` : basePath[area]}>Cancel</a>
        </div>
      </form>
      <aside aria-label="Preview" className="card min-w-0 space-y-3 lg:sticky lg:top-4">
        <h2>Preview</h2>
        {shown.stem || shown.options.some((o) => o.text) ? <QuestionView q={{ ...shown, numericAnswer: Number(shown.numericAnswer) || 0, tolerance: Number(shown.tolerance) || 0 }} /> : <p className="text-soft">Your question will appear here as you type.</p>}
      </aside>
    </div>
  );
}
