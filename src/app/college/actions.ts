"use server";

import { recordConsent, setConsentRequired, withdrawConsent } from "@/features/people/consent";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addClass, addSection, removeClass, removeSection, startYear } from "@/features/academics/service";
import { loginIdField, nameField } from "@/features/people/fields";
import { checkStudentRows, importStudents, MAX_ROWS, parseStudentFile, type RawRow } from "@/features/people/import";
import { addStaff, addStudents, assignTeacher, eraseStudent, moveStudent, resetPassword, setUserStatus, unassignTeacher } from "@/features/people/service";
import { attempt, field, idField, parse, type ActionState } from "@/lib/action";
import type { Actor } from "@/lib/auth/actor";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";

async function asAdmin(run: (actor: Actor) => Promise<ActionState>): Promise<ActionState> {
  const { actor } = await requireUser("college_admin");
  const result = await attempt(() => run(actor));
  if (!result.error) revalidatePath("/college", "layout");
  return result;
}

export async function saveYear(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await startYear(actor, field(form, "name"));
    return { ok: "Academic year started. Now add its classes." };
  });
}
export async function saveClass(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await addClass(actor, field(form, "name"));
    return { ok: "Class added." };
  });
}
export async function saveSection(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await addSection(actor, idField(form, "classId"), field(form, "name"));
    return { ok: "Section added." };
  });
}
export async function dropClass(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await removeClass(actor, idField(form, "id"));
    return {};
  });
}
export async function dropSection(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await removeSection(actor, idField(form, "id"));
    return {};
  });
}

export async function saveStudent(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    const input = parse(z.object({ name: nameField, loginId: loginIdField }), Object.fromEntries(form));
    const credentials = await addStudents(actor, [{ ...input, sectionId: idField(form, "sectionId", "Choose a section.") }]);
    return { ok: `${input.name} was added.`, credentials };
  });
}
export async function saveStaff(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    const input = parse(z.object({ name: nameField, loginId: loginIdField, role: z.enum(["teacher", "college_admin"]) }), Object.fromEntries(form));
    return { ok: `${input.name} was added.`, credentials: [await addStaff(actor, input)] };
  });
}
export async function moveToSection(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await moveStudent(actor, idField(form, "userId"), idField(form, "sectionId", "Choose a section."));
    return { ok: "Section changed." };
  });
}
export async function switchAccount(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    const status = field(form, "status") === "active" ? "active" : "disabled";
    await setUserStatus(actor, idField(form, "userId"), status);
    return { ok: status === "active" ? "Account turned on." : "Account turned off." };
  });
}
export async function eraseDetails(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await eraseStudent(actor, idField(form, "userId"));
    return { ok: "Details erased." };
  });
}
export async function saveConsent(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    const ids = parse(z.array(z.uuid()).min(1, "Tick at least one student.").max(1000), form.getAll("student"));
    const count = await recordConsent(actor, ids, parse(z.iso.date("Enter the date on the forms."), field(form, "signedOn")));
    return { ok: count === 1 ? "Consent recorded for 1 student." : `Consent recorded for ${count} students.` };
  });
}
export async function dropConsent(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await withdrawConsent(actor, idField(form, "userId"));
    return {};
  });
}
export async function switchConsent(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    const required = field(form, "required") === "yes";
    await setConsentRequired(actor, required);
    return { ok: required ? "Only students with recorded consent can start a test now." : "Students can start tests without recorded consent." };
  });
}
export async function newPassword(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => ({ ok: "Password reset.", credentials: [await resetPassword(actor, idField(form, "userId"))] }));
}
export async function saveAssignment(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await assignTeacher(actor, { teacherId: idField(form, "teacherId"), sectionId: idField(form, "sectionId", "Choose a section."), subjectId: field(form, "subjectId") });
    return { ok: "Assigned." };
  });
}
export async function dropAssignment(_: ActionState, form: FormData) {
  return asAdmin(async (actor) => {
    await unassignTeacher(actor, idField(form, "id"));
    return {};
  });
}

export type PreviewRow = RawRow & { errors: string[] };
export async function previewUpload(form: FormData): Promise<{ error?: string; rows?: PreviewRow[] }> {
  const { actor } = await requireUser("college_admin");
  let rows: PreviewRow[] = [];
  const result = await attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("Choose an Excel file first.");
    rows = (await checkStudentRows(actor, await parseStudentFile(file))).map(({ row, loginId, name, className, sectionName, errors }) => ({ row, loginId, name, className, sectionName, errors }));
    return {};
  });
  return result.error ? { error: result.error } : { rows };
}

const text = z.string().max(500);
const rowsInput = z.array(z.object({ row: z.number().int(), loginId: text, name: text, className: text, sectionName: text })).min(1).max(MAX_ROWS);
export async function confirmUpload(rows: RawRow[]): Promise<ActionState> {
  return asAdmin(async (actor) => {
    const credentials = await importStudents(actor, parse(rowsInput, rows));
    return { ok: `${credentials.length} students were added.`, credentials };
  });
}
