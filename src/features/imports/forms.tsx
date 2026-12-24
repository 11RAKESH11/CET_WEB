"use client";

import { useState } from "react";
import { draftWithAi, readPaper } from "@/app/questions/import-actions";
import { ActionForm } from "@/components/form";
import { difficultyName, sourceName, typeName, type Area } from "@/features/questions/labels";
import type { Syllabus } from "@/features/questions/service";

function Place({ syllabus, topics, chapterLabel }: { syllabus: Syllabus; topics?: boolean; chapterLabel: string }) {
  const [subjectId, setSubject] = useState(syllabus[0]!.id);
  const [chapterId, setChapter] = useState("");
  const subject = syllabus.find((s) => s.id === subjectId)!;
  const chapter = subject.chapters.find((c) => c.id === chapterId);
  return (
    <>
      <label><span className="label">Subject</span><select className="input" name="subjectId" value={subjectId} onChange={(e) => { setSubject(e.target.value); setChapter(""); }}>{syllabus.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="min-w-0"><span className="label">{chapterLabel}</span>
        <select className="input" name="chapterId" required value={chapterId} onChange={(e) => setChapter(e.target.value)}>
          <option value="" disabled>Choose a chapter</option>
          {(["I PU", "II PU"] as const).map((l) => <optgroup key={l} label={l}>{subject.chapters.filter((c) => c.level === l).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
        </select>
      </label>
      {topics && <label className="min-w-0"><span className="label">Topic</span><select key={chapterId} className="input" name="topicId" disabled={!chapter}><option value="">Any topic in the chapter</option>{chapter?.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
      <label><span className="label">Difficulty</span><select className="input" name="difficulty" defaultValue="medium">{Object.entries(difficultyName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    </>
  );
}

export function PaperForm({ area, syllabus }: { area: Area; syllabus: Syllabus }) {
  const [source, setSource] = useState("original");
  return (
    <section className="card">
      <ActionForm action={readPaper.bind(null, area)} submit="Read questions">
        <p>Number each question and letter its options, as in a printed paper. Answers can be under each question or in a key at the end. Nothing is added until you have checked it.</p>
        <p>Use the Word file if you have it. PDF files lose pictures and the layout of equations, and scanned pages cannot be read.</p>
        <label className="block max-w-md"><span className="label">Word (.docx) or PDF file, up to 8 MB</span><input className="input py-2" type="file" name="file" accept=".docx,.pdf" required /></label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Place syllabus={syllabus} chapterLabel="Chapter for most of them" /></div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label><span className="label">Where are they from?</span><select className="input" name="sourceType" value={source} onChange={(e) => setSource(e.target.value)}>{Object.entries(sourceName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {source !== "original" && <label><span className="label">Source and licence</span><input className="input" name="sourceDetail" maxLength={300} required /></label>}
        </div>
      </ActionForm>
    </section>
  );
}

export function DraftForm({ area, syllabus, most }: { area: Area; syllabus: Syllabus; most: number }) {
  return (
    <section className="card">
      <ActionForm action={draftWithAi.bind(null, area)} submit="Draft questions">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Place syllabus={syllabus} topics chapterLabel="Chapter" />
          <label><span className="label">Type</span><select className="input" name="type">{Object.entries(typeName).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label><span className="label">How many, up to {most}</span><input className="input" type="number" name="count" min={1} max={most} defaultValue={Math.min(5, most)} required /></label>
        </div>
        <label className="block"><span className="label">Note for the AI (optional)</span><textarea className="input py-2" name="note" rows={2} maxLength={500} placeholder="For example: mostly numerical problems on capacitors in series" /></label>
        <p>Your note goes to an AI company outside India. Do not put a student&apos;s name or details in it.</p>
      </ActionForm>
    </section>
  );
}
