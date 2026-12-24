"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  acceptLate, addQuestions, assignTest, autoPick, changeTimes, createTest, deleteTest, newTestInput, publishTest, releaseResults, removeQuestion, removeSection, saveSection, saveSettings, sectionInput, settingsInput, unassignTest,
} from "@/features/tests/service";
import { correctionInput, correctKey, giveExtraTime } from "@/features/tests/results";
import { readTime } from "@/features/tests/time";
import { attempt, field, idField, isId, parse, type ActionState } from "@/lib/action";
import type { Actor } from "@/lib/auth/actor";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";

type Act = (state: ActionState, form: FormData) => Promise<ActionState>;

async function change(run: (actor: Actor) => Promise<string | void>): Promise<ActionState> {
  const { actor } = await requireUser("college_admin", "teacher");
  const result = await attempt(async () => ({ ok: (await run(actor)) || undefined }));
  if (!result.error) revalidatePath("/tests", "layout");
  return result;
}
const test = (f: FormData) => idField(f, "testId");
const optional = (f: FormData, name: string) => field(f, name).trim() || null;
const number = (f: FormData, name: string) => field(f, name).trim() || undefined;
function time(f: FormData, name: string, label: string) {
  const value = readTime(field(f, name));
  if (!value) throw new UserError(`Choose the ${label} date and time.`);
  return value;
}

export const create: Act = async (_, f) => {
  let id = "";
  const result = await change(async (a) => void (id = await createTest(a, parse(newTestInput, { title: field(f, "title"), mode: field(f, "mode"), templateId: optional(f, "templateId"), subjectId: optional(f, "subjectId") }))));
  if (result.error) return result;
  redirect(`/tests/${id}`);
};
export const settings: Act = async (_, f) =>
  change(async (a) => {
    await saveSettings(a, test(f), parse(settingsInput, {
      title: field(f, "title"), mode: field(f, "mode"), instructions: field(f, "instructions"), durationMinutes: number(f, "durationMinutes"),
      shuffleQuestions: f.get("shuffleQuestions") === "on", shuffleOptions: f.get("shuffleOptions") === "on", accessCode: field(f, "accessCode"),
    }));
    return "Saved.";
  });
export const section: Act = async (_, f) =>
  change(async (a) => {
    const id = optional(f, "sectionId");
    await saveSection(a, test(f), id && isId(id) ? id : null, parse(sectionInput, {
      name: field(f, "name"), subjectId: optional(f, "subjectId"), type: optional(f, "type"), count: number(f, "count"), correct: number(f, "correct"), wrong: number(f, "wrong"), partial: f.get("partial") === "on", maxAnswers: optional(f, "maxAnswers"),
    }));
    return id ? "Saved." : "Section added.";
  });
export const dropSection: Act = async (_, f) => change((a) => removeSection(a, test(f), idField(f, "sectionId")));
export const add: Act = async (_, f) =>
  change(async (a) => {
    const n = await addQuestions(a, test(f), idField(f, "sectionId"), parse(z.array(z.uuid()).max(100), f.getAll("question")));
    return `${n === 1 ? "1 question" : `${n} questions`} added.`;
  });
export const auto: Act = async (_, f) =>
  change(async (a) => {
    const level = (name: string) => parse(z.coerce.number().int("Enter whole numbers.").min(0, "Enter 0 or more.").max(300, "Enter at most 300."), field(f, name) || 0);
    const { added, short } = await autoPick(a, test(f), idField(f, "sectionId"), { chapterIds: parse(z.array(z.uuid()).max(200), f.getAll("chapter")), easy: level("easy"), medium: level("medium"), hard: level("hard") });
    return `${added === 1 ? "1 question" : `${added} questions`} added. ${short}`;
  });
export const dropQuestion: Act = async (_, f) => change((a) => removeQuestion(a, test(f), idField(f, "linkId")));
export const publish: Act = async (_, f) => change((a) => publishTest(a, test(f)));
export const remove: Act = async (_, f) => {
  const result = await change((a) => deleteTest(a, test(f)));
  if (result.error) return result;
  redirect("/tests");
};
export const assign: Act = async (_, f) =>
  change(async (a) => {
    await assignTest(a, test(f), parse(z.array(z.uuid()).max(200), f.getAll("section")), time(f, "opensAt", "opening"), time(f, "closesAt", "closing"));
    return "Assigned. Students can see it now.";
  });
export const retime: Act = async (_, f) =>
  change(async (a) => {
    await changeTimes(a, test(f), idField(f, "assignmentId"), time(f, "opensAt", "opening"), time(f, "closesAt", "closing"));
    return "Times changed.";
  });
export const unassign: Act = async (_, f) => change((a) => unassignTest(a, test(f), idField(f, "assignmentId")));
export const release: Act = async (_, f) => change((a) => releaseResults(a, test(f)));
export const correct: Act = async (_, f) =>
  change(async (a) => {
    const input = parse(correctionInput, { action: field(f, "action"), correct: f.getAll("option").map(String), answer: optional(f, "answer"), tolerance: field(f, "tolerance").trim() || 0, reason: field(f, "reason") });
    const n = await correctKey(a, test(f), idField(f, "questionId"), input);
    return `Changed. ${n === 1 ? "1 test was" : `${n} tests were`} marked again.`;
  });
export const extraTime: Act = async (_, f) =>
  change(async (a) => {
    const who = field(f, "who");
    const attemptId = field(f, "attemptId");
    const { students, reopened } = await giveExtraTime(a, test(f), isId(attemptId) ? { attemptId } : isId(who) ? { sectionId: who } : {}, Number(field(f, "minutes")));
    return reopened ? "Reopened. The student can continue now." : `Extra time given to ${students === 1 ? "1 student" : `${students} students`}. It appears on their screens within a minute.`;
  });
export const late: Act = async (_, f) => change((a) => acceptLate(a, test(f), idField(f, "attemptId")));
