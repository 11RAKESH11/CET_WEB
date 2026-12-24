"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { scopeFor } from "@/features/questions/current-scope";
import { checkQuestionRows, importQuestions, MAX_ROWS, parseQuestionFile, type Batch, type RawQuestion } from "@/features/questions/import";
import { questionInput, sourceTypes, type QuestionInput } from "@/features/questions/input";
import { basePath, type Area } from "@/features/questions/labels";
import { createQuestion, deleteQuestion, reviewQuestions, saveImage, setArchived, updateQuestion, type Seen } from "@/features/questions/service";
import { attempt, field, idField, parse, type ActionState } from "@/lib/action";
import { UserError } from "@/lib/errors";

const seenInput = z.object({ versionId: z.uuid(), revision: z.number().int() });
const refresh = (area: Area) => revalidatePath(basePath[area], "layout");

export async function saveQuestion(area: Area, existing: { id: string; versionId: string; revision: number } | null, raw: unknown, submit: boolean): Promise<ActionState> {
  const scope = await scopeFor(area);
  let id = existing?.id;
  const result = await attempt(async () => {
    const input = parse(questionInput, raw);
    if (existing) await updateQuestion(scope, parse(z.uuid(), existing.id), parse(seenInput, existing), input, submit === true);
    else id = await createQuestion(scope, input, submit === true);
    return {};
  });
  if (result.error) return result;
  refresh(area);
  redirect(`${basePath[area === "platform" ? "platform" : "college"]}/${id}`);
}

export async function uploadImage(area: Area, form: FormData): Promise<{ id?: string; error?: string }> {
  const scope = await scopeFor(area);
  let id: string | undefined;
  const result = await attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a picture first.");
    id = await saveImage(scope, file);
    return {};
  });
  return { id, error: result.error };
}

export async function review(area: Area, items: Seen[], decision: "approve" | "send_back", note: string): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => {
    const list = parse(z.array(seenInput.extend({ questionId: z.uuid() })).max(100), items);
    await reviewQuestions(scope, list, decision === "approve" ? "approve" : "send_back", String(note));
    return { ok: decision === "approve" ? `${list.length === 1 ? "1 question" : `${list.length} questions`} approved.` : "Sent back to the author." };
  });
  if (!result.error) refresh(area);
  return result;
}

export async function archive(area: Area, _: ActionState, form: FormData): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => {
    const archived = field(form, "archived") === "yes";
    await setArchived(scope, idField(form, "id"), archived);
    return { ok: archived ? "Archived. New tests cannot use it." : "Restored." };
  });
  if (!result.error) refresh(area);
  return result;
}

export async function remove(area: Area, _: ActionState, form: FormData): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => {
    await deleteQuestion(scope, idField(form, "id"));
    return {};
  });
  if (result.error) return result;
  refresh(area);
  redirect(basePath[area === "platform" ? "platform" : "college"]);
}

const rowsInput = z.array(z.object({ row: z.number().int(), cells: z.array(z.string().max(40000)).max(20), dateIn: z.string().max(100).optional() })).min(1).max(MAX_ROWS);
const batchInput = z.object({ subjectId: z.string(), sourceType: z.enum(sourceTypes), sourceDetail: z.string().max(300), rightsConfirmed: z.boolean() });

export type UploadPreview = { error?: string; rows?: { raw: RawQuestion; errors: string[]; summary: string }[]; samples?: QuestionInput[]; batch?: Batch };

export async function previewQuestions(area: Area, form: FormData): Promise<UploadPreview> {
  const scope = await scopeFor(area);
  let preview: UploadPreview = {};
  const result = await attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("Choose an Excel file first.");
    const batch = parse(batchInput, { subjectId: field(form, "subjectId"), sourceType: field(form, "sourceType"), sourceDetail: field(form, "sourceDetail").trim(), rightsConfirmed: form.get("rights") === "on" });
    const raw = await parseQuestionFile(file);
    const checked = await checkQuestionRows(scope, raw, batch);
    preview = { batch, rows: checked.map((c, i) => ({ raw: raw[i]!, errors: c.errors, summary: c.summary })), samples: checked.flatMap((c) => c.input ?? []).slice(0, 5) };
    return {};
  });
  return result.error ? { error: result.error } : preview;
}

export async function confirmQuestions(area: Area, rows: RawQuestion[], batch: Batch): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => {
    const added = await importQuestions(scope, parse(rowsInput, rows), parse(batchInput, batch));
    return { ok: `${added === 1 ? "1 question is" : `${added} questions are`} waiting for review.` };
  });
  if (!result.error) refresh(area);
  return result;
}
