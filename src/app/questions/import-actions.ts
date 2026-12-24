"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { discardBatch, draftMeta, importPaper, itemInput, paperMeta, removeItem, saveItem, sendItems, startDraft, type ItemInput } from "@/features/imports/batches";
import { scopeFor } from "@/features/questions/current-scope";
import { basePath, type Area } from "@/features/questions/labels";
import { attempt, field, parse, type ActionState } from "@/lib/action";
import { UserError } from "@/lib/errors";

// `area` comes from the browser, so it is only ever used to pick one of the two known paths.
const base = (area: Area) => basePath[area === "platform" ? "platform" : "college"];
const id = (value: string) => parse(z.uuid(), value);

export async function readPaper(area: Area, _: ActionState, form: FormData): Promise<ActionState> {
  const scope = await scopeFor(area);
  let batch = "";
  const result = await attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("Choose a file first.");
    batch = await importPaper(scope, file, parse(paperMeta, { subjectId: field(form, "subjectId"), chapterId: field(form, "chapterId"), difficulty: field(form, "difficulty"), sourceType: field(form, "sourceType"), sourceDetail: field(form, "sourceDetail") }));
    return {};
  });
  if (result.error) return result;
  redirect(`${base(area)}/batch/${batch}`);
}

export async function draftWithAi(area: Area, _: ActionState, form: FormData): Promise<ActionState> {
  const scope = await scopeFor(area);
  let batch = "";
  const result = await attempt(async () => {
    const started = await startDraft(scope, parse(draftMeta, { subjectId: field(form, "subjectId"), chapterId: field(form, "chapterId"), topicId: field(form, "topicId") || null, difficulty: field(form, "difficulty"), type: field(form, "type"), count: Number(field(form, "count")), note: field(form, "note") }));
    batch = started.id;
    after(started.finish); // takes a minute or two, so the page opens first and waits for it
    return {};
  });
  if (result.error) return result;
  redirect(`${base(area)}/batch/${batch}`);
}

/** With `back`, returns to the list, as the full editor needs. */
export async function changeItem(area: Area, batch: string, item: string, changes: Partial<ItemInput>, back = false): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => {
    await saveItem(scope, id(batch), id(item), parse(itemInput.partial(), changes), back === true);
    return {};
  });
  if (result.error) return result;
  revalidatePath(`${base(area)}/batch/${batch}`);
  if (back) redirect(`${base(area)}/batch/${batch}#q-${item}`);
  return result;
}

export async function markChecked(area: Area, batch: string, item: string): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => { await saveItem(scope, id(batch), id(item), {}, true); return {}; });
  revalidatePath(`${base(area)}/batch/${batch}`);
  return result;
}

export async function dropItem(area: Area, batch: string, item: string): Promise<ActionState> {
  const scope = await scopeFor(area);
  const result = await attempt(async () => { await removeItem(scope, id(batch), id(item)); return {}; });
  revalidatePath(`${base(area)}/batch/${batch}`);
  return result;
}

export async function sendForReview(area: Area, batch: string, items: string[], rights: boolean): Promise<ActionState> {
  const scope = await scopeFor(area);
  let left = 1;
  const result = await attempt(async () => {
    const done = await sendItems(scope, id(batch), parse(z.array(z.uuid()).max(200), items), rights === true);
    left = done.left;
    return { ok: `${done.sent === 1 ? "1 question is" : `${done.sent} questions are`} waiting for review.` };
  });
  if (result.error) return result;
  revalidatePath(base(area), "layout");
  if (!left) redirect(`${base(area)}/review`);
  return result;
}

export async function discard(area: Area, batch: string): Promise<ActionState> {
  const scope = await scopeFor(area);
  await discardBatch(scope, id(batch));
  redirect(`${base(area)}/upload/paper`);
}
