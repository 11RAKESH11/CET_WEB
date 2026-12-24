import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { media, questionBatches, questions, type BatchItem } from "@/db/schema";
import { difficulties, fingerprintOf, imagesIn, questionInput, questionTypes, sourceTypes, type QuestionInput } from "@/features/questions/input";
import { inBank, requireSubject, type Bank, type Scope } from "@/features/questions/scope";
import { findRepeats, getSyllabus, imageType, insertQuestions } from "@/features/questions/service";
import { UserError } from "@/lib/errors";
import { draftQuestions, DraftError, MAX_DRAFTS, MODEL_NAME, mostCost, type DraftRequest } from "./ai";
import { reserve, settle } from "./budget";
import { readQuestions } from "./paper";
import { readPdf } from "./pdf";
import { readWord } from "./word";

// Imported and AI-drafted questions wait here until a person has completed them.
// From here they can only go to review, never straight into tests.

export const MAX_FILE = 8 * 1024 * 1024;
const MAX_FOUND = 200;
const GONE = "These questions are no longer here. They may have been sent or removed already.";

export const paperMeta = z.object({
  subjectId: z.string(), chapterId: z.uuid("Choose a chapter."), difficulty: z.enum(difficulties),
  sourceType: z.enum(sourceTypes), sourceDetail: z.string().trim().max(300),
});
export type PaperMeta = z.infer<typeof paperMeta>;
export const draftMeta = z.object({
  subjectId: z.string(), chapterId: z.uuid("Choose a chapter."), topicId: z.uuid().nullable(), difficulty: z.enum(difficulties), type: z.enum(questionTypes),
  count: z.number().int().min(1, "Ask for at least 1 question.").max(MAX_DRAFTS, `Ask for at most ${MAX_DRAFTS} questions at a time.`), note: z.string().trim().max(500, "The note can have at most 500 characters."),
});
export const itemInput = z.object({
  chapterId: z.uuid("Choose a chapter."), topicId: z.uuid().nullable(), difficulty: z.enum(difficulties), type: z.enum(questionTypes), stem: z.string().max(5000, "The question is too long."),
  options: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,8}$/), text: z.string().max(1000, "An option is too long.") })).max(6), correct: z.array(z.string().max(8)).max(6),
  numericAnswer: z.string().max(40), tolerance: z.string().max(40), explanation: z.string().max(5000, "The explanation is too long."),
});
export type ItemInput = z.infer<typeof itemInput>;

async function placeOf(scope: Scope, subjectId: string, chapterId: string) {
  const subject = (await getSyllabus(scope)).find((s) => s.id === subjectId);
  const chapter = subject?.chapters.find((c) => c.id === chapterId);
  if (!subject || !chapter) throw new UserError("Choose a chapter from this subject.");
  return { subject, chapter };
}

export async function importPaper(scope: Scope, file: File, meta: PaperMeta): Promise<string> {
  if (!file.size) throw new UserError("Choose a file first.");
  if (file.size > MAX_FILE) throw new UserError("The file is larger than 8 MB. Make its pictures smaller, or split it.");
  if (meta.sourceType !== "original" && !meta.sourceDetail) throw new UserError("Say where these questions came from, including the licence if there is one.");
  await placeOf(scope, meta.subjectId, meta.chapterId);
  const bytes = Buffer.from(await file.arrayBuffer());
  // The first bytes decide, not the file's name.
  const kind = bytes.toString("latin1", 0, 1024).includes("%PDF-") ? "pdf" : bytes.toString("latin1", 0, 2) === "PK" ? "word" : undefined;
  if (!kind) throw new UserError(bytes.readUInt32BE(0) === 0xd0cf11e0 ? "This is an old Word file (.doc). Open it in Word and save it as .docx." : "Choose a Word document (.docx) or a PDF.");
  const paper = await (kind === "pdf" ? readPdf : readWord)(bytes);
  const found = readQuestions(paper);
  if (!found.length) throw new UserError("No questions were found. Each question must start with its number, such as 1. or Q1.");
  if (found.length > MAX_FOUND) throw new UserError(`This file has ${found.length} questions. One file can have ${MAX_FOUND}. Split it into smaller files.`);
  const items = found.map((q): BatchItem => ({
    id: randomUUID(), notes: q.notes, chapterId: meta.chapterId, topicId: null, difficulty: meta.difficulty, type: !q.options.length ? "numerical" : q.correct.length > 1 ? "multiple" : "single",
    stem: q.stem.slice(0, 5000), options: q.options.map((o) => ({ ...o, text: o.text.slice(0, 1000) })), correct: q.correct, numericAnswer: q.numericAnswer, tolerance: "0", explanation: q.explanation.slice(0, 5000),
  }));
  const used = new Set(imagesIn(...items.flatMap((i) => [i.stem, i.explanation, ...i.options.map((o) => o.text)])));
  return inBank(scope, async (bank) => {
    requireSubject(bank, meta.subjectId);
    const pictures = paper.pictures.flatMap((p) => { const contentType = used.has(p.id) && imageType(p.bytes); return contentType ? [{ id: p.id, tenantId: bank.tenantId, contentType, bytes: p.bytes, createdBy: bank.personId }] : []; });
    for (const p of pictures) await bank.tx.insert(media).values(p);
    const saved = new Set(pictures.map((p) => p.id));
    for (const i of items) if (imagesIn(i.stem, i.explanation, ...i.options.map((o) => o.text)).some((id) => !saved.has(id))) i.notes.push("A picture could not be read. Remove it and add it again.");
    const [row] = await bank.tx.insert(questionBatches).values({ tenantId: bank.tenantId, createdBy: bank.personId, kind, status: "ready", title: file.name.slice(0, 120) || "Paper", subjectId: meta.subjectId, sourceType: meta.sourceType, sourceDetail: meta.sourceDetail, items }).returning({ id: questionBatches.id });
    await bank.log("question.file_read", { subject: meta.subjectId, count: items.length });
    return row!.id;
  });
}

/** Reserves the money and returns at once. `finish` does the slow part afterwards. */
export async function startDraft(scope: Scope, meta: z.infer<typeof draftMeta>): Promise<{ id: string; finish: () => Promise<void> }> {
  const { subject, chapter } = await placeOf(scope, meta.subjectId, meta.chapterId);
  if (meta.topicId && !chapter.topics.some((t) => t.id === meta.topicId)) throw new UserError("Choose a topic from this chapter.");
  const run = await reserve(scope, meta.count, mostCost(meta.count));
  const id = await inBank(scope, async (bank) => {
    const [row] = await bank.tx.insert(questionBatches).values({ tenantId: bank.tenantId, createdBy: bank.personId, kind: "ai", status: "working", title: `AI drafts: ${chapter.name}`, subjectId: subject.id, sourceType: "ai_draft", sourceDetail: MODEL_NAME }).returning({ id: questionBatches.id });
    await bank.log("question.ai_drafted", { subject: subject.id, count: meta.count });
    return row!.id;
  }).catch(async (e) => { await settle(run, "failed", 0, 0); throw e; });
  const request: DraftRequest = { ...meta, subject: subject.name, level: chapter.level, chapter: chapter.name, topics: chapter.topics.map(({ id, name }) => ({ id, name })) };
  const done = (values: Partial<typeof questionBatches.$inferInsert>) => inBank(scope, (bank) => bank.tx.update(questionBatches).set(values).where(mine(bank, id)));
  return {
    id,
    finish: async () => {
      try {
        const { items, costUsd } = await draftQuestions(request);
        await settle(run, "done", items.length, costUsd);
        await done({ status: "ready", items: items.map((i) => ({ ...i, id: randomUUID(), chapterId: chapter.id })) });
      } catch (e) {
        // Without a known cost, the amount set aside stays counted.
        await settle(run, "failed", 0, e instanceof DraftError ? e.costUsd : mostCost(meta.count));
        await done({ status: "failed", message: e instanceof DraftError ? e.message : "AI drafting did not work this time. Try again." });
        if (!(e instanceof DraftError)) throw e;
      }
    },
  };
}

const mine = (bank: Bank, id: string) => and(eq(questionBatches.id, id), bank.own(questionBatches.tenantId), eq(questionBatches.createdBy, bank.personId));

const number = (text: string) => (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text.trim()) ? Number(text) : NaN);
type BatchRow = typeof questionBatches.$inferSelect;
const toInput = (batch: BatchRow, item: BatchItem, rightsConfirmed: boolean) =>
  questionInput.safeParse({
    ...item, subjectId: batch.subjectId, numericAnswer: item.type === "numerical" && item.numericAnswer.trim() ? number(item.numericAnswer) : null, tolerance: item.tolerance.trim() ? number(item.tolerance) : 0,
    sourceType: batch.sourceType, sourceDetail: batch.sourceDetail, rightsConfirmed,
  });
export type CheckedItem = BatchItem & { problems: string[] };

export async function getBatch(scope: Scope, id: string) {
  const batch = await inBank(scope, async (bank) => (await bank.tx.select().from(questionBatches).where(mine(bank, id)))[0]);
  if (!batch) return;
  const checked = batch.items.map((item) => ({ item, result: toInput(batch, item, true) }));
  const prints = checked.map((c) => (c.result.success ? fingerprintOf(c.result.data) : undefined));
  const repeats = await findRepeats(scope, prints.filter((p) => p !== undefined));
  const items = checked.map(({ item, result }, i): CheckedItem => {
    const problems = result.success ? [] : [...new Set(result.error.issues.map((x) => x.message))];
    const print = prints[i];
    if (print && repeats.has(print)) problems.push("This question is already in your bank. Remove it here.");
    else if (print && prints.indexOf(print) < i) problems.push(`This is the same as question ${prints.indexOf(print) + 1} here. Remove one of them.`);
    return { ...item, problems };
  });
  const stopped = batch.status === "working" && Date.now() - batch.createdAt.getTime() > 15 * 60_000;
  return { ...batch, items, ...(stopped && { status: "failed" as const, message: "AI drafting was interrupted. Try again." }) };
}

export const listBatches = (scope: Scope) =>
  inBank(scope, async (bank) => {
    const rows = await bank.tx.select().from(questionBatches).where(and(bank.own(questionBatches.tenantId), eq(questionBatches.createdBy, bank.personId))).orderBy(desc(questionBatches.createdAt)).limit(50);
    return rows.map(({ id, title, status, items, createdAt }) => ({ id, title, status, count: items.length, createdAt }));
  });

async function lock(bank: Bank, id: string): Promise<BatchRow> {
  const [batch] = await bank.tx.select().from(questionBatches).where(mine(bank, id)).for("update");
  if (!batch || batch.status !== "ready") throw new UserError(GONE);
  requireSubject(bank, batch.subjectId);
  return batch;
}
const store = async (bank: Bank, id: string, items: BatchItem[]) => {
  if (items.length) await bank.tx.update(questionBatches).set({ items }).where(eq(questionBatches.id, id));
  else await bank.tx.delete(questionBatches).where(eq(questionBatches.id, id));
};

/** Saves any part of a question. `looked` means that the person has dealt with its notes. */
export const saveItem = (scope: Scope, id: string, itemId: string, changes: Partial<ItemInput>, looked: boolean) =>
  inBank(scope, async (bank) => {
    const batch = await lock(bank, id);
    if (!batch.items.some((i) => i.id === itemId)) throw new UserError(GONE);
    await store(bank, id, batch.items.map((i) => (i.id === itemId ? { ...i, ...changes, notes: looked ? [] : i.notes } : i)));
  });

export const removeItem = (scope: Scope, id: string, itemId: string) =>
  inBank(scope, async (bank) => store(bank, id, (await lock(bank, id)).items.filter((i) => i.id !== itemId)));

export const discardBatch = (scope: Scope, id: string) => inBank(scope, async (bank) => void (await bank.tx.delete(questionBatches).where(mine(bank, id))));

/** All or none. Every question is created waiting for review. */
export const sendItems = (scope: Scope, id: string, itemIds: string[], rightsConfirmed: boolean) =>
  inBank(scope, async (bank) => {
    const batch = await lock(bank, id);
    const chosen = batch.items.filter((i) => itemIds.includes(i.id));
    if (!chosen.length || chosen.length !== new Set(itemIds).size) throw new UserError(GONE);
    if (!rightsConfirmed) throw new UserError("Confirm that you have the right to use these questions.");
    const inputs: QuestionInput[] = chosen.map((item) => {
      const place = `Question ${batch.items.indexOf(item) + 1}: `;
      if (item.notes.length) throw new UserError(`${place}check the note on it first.`);
      const result = toInput(batch, item, true);
      if (!result.success) throw new UserError(place + result.error.issues[0]!.message);
      return result.data;
    });
    const prints = inputs.map(fingerprintOf);
    const known = new Set((await bank.tx.select({ f: questions.fingerprint }).from(questions).where(and(bank.own(questions.tenantId), inArray(questions.fingerprint, prints)))).map((r) => r.f));
    const repeat = prints.findIndex((p, i) => known.has(p) || prints.indexOf(p) < i);
    if (repeat >= 0) throw new UserError(`Question ${batch.items.indexOf(chosen[repeat]!) + 1} is already in your bank, or is here twice.`);
    await insertQuestions(bank, inputs, true);
    await store(bank, id, batch.items.filter((i) => !itemIds.includes(i.id)));
    await bank.log("question.imported", { subject: batch.subjectId, count: inputs.length });
    return { sent: inputs.length, left: batch.items.length - inputs.length };
  });
