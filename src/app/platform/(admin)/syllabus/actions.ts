"use server";

import { revalidatePath } from "next/cache";
import { addChapter, addTopic, removeChapter, removeTopic, saveChapter } from "@/features/syllabus/service";
import { attempt, field, idField, type ActionState } from "@/lib/action";
import type { PlatformActor } from "@/lib/auth/actor";
import { requirePlatform } from "@/lib/auth/session";

async function change(run: (actor: PlatformActor) => Promise<unknown>, ok?: string): Promise<ActionState> {
  const actor = await requirePlatform();
  const result = await attempt(async () => { await run(actor); return { ok }; });
  if (!result.error) revalidatePath("/platform/syllabus");
  return result;
}
export const newChapter = async (_: ActionState, f: FormData) => change((a) => addChapter(a, field(f, "subjectId"), field(f, "level") === "I PU" ? "I PU" : "II PU", field(f, "name")), "Chapter added.");
export const editChapter = async (_: ActionState, f: FormData) => change((a) => saveChapter(a, idField(f, "id"), field(f, "name"), f.getAll("exam").map(String)), "Saved.");
export const dropChapter = async (_: ActionState, f: FormData) => change((a) => removeChapter(a, idField(f, "id")));
export const newTopic = async (_: ActionState, f: FormData) => change((a) => addTopic(a, idField(f, "chapterId"), field(f, "name")), "Topic added.");
export const dropTopic = async (_: ActionState, f: FormData) => change((a) => removeTopic(a, idField(f, "id")));
