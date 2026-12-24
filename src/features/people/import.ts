import { getStructure } from "@/features/academics/service";
import { requireRole, type Actor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";
import { makeTemplate, readSheet } from "@/lib/sheet";
import { loginIdField, nameField } from "./fields";
import { addStudents, findTakenLoginIds, type NewStudent } from "./service";

export const MAX_ROWS = 1000;
const HEADERS = ["Roll number", "Full name", "Class", "Section"];

export type RawRow = { row: number; loginId: string; name: string; className: string; sectionName: string };
export type CheckedRow = RawRow & { errors: string[]; student?: NewStudent };

export const studentTemplate = () => makeTemplate("Students", HEADERS.map((header) => ({ header, width: header === "Full name" ? 32 : 18 })));

export async function parseStudentFile(file: File): Promise<RawRow[]> {
  const rows = await readSheet(file, HEADERS, MAX_ROWS, "students");
  return rows.map(({ row, cells }) => {
    const [loginId = "", name = "", className = "", sectionName = ""] = cells.map((c) => c.replace(/\s+/g, " "));
    return { row, loginId, name, className, sectionName };
  });
}

/** Runs for the preview and again when saving, so an edited request gains nothing. */
export async function checkStudentRows(actor: Actor, rows: RawRow[]): Promise<CheckedRow[]> {
  requireRole(actor, "college_admin");
  if (rows.length > MAX_ROWS) throw new UserError(`One upload can hold ${MAX_ROWS} students.`);
  const { sections } = await getStructure(actor);
  const key = (className: string, sectionName: string) => `${className}\n${sectionName}`.toLowerCase();
  const sectionIds = new Map(sections.map((s) => [key(s.className, s.name), s.id]));
  const taken = await findTakenLoginIds(actor, rows.map((r) => r.loginId.toLowerCase()));
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const errors: string[] = [];
    const loginId = loginIdField.safeParse(r.loginId);
    const name = nameField.safeParse(r.name);
    if (!r.loginId) errors.push("Roll number is missing.");
    else if (!loginId.success) errors.push("Roll number has characters that are not allowed, or is the wrong length.");
    else {
      const earlier = seen.get(loginId.data);
      if (earlier) errors.push(`Roll number is repeated from row ${earlier}.`);
      else seen.set(loginId.data, r.row);
      if (taken.has(loginId.data)) errors.push("Roll number is already in use.");
    }
    if (!name.success) errors.push(r.name ? name.error.issues[0]!.message : "Name is missing.");
    const sectionId = sectionIds.get(key(r.className, r.sectionName));
    if (!sectionId) errors.push(r.className && r.sectionName ? `There is no class "${r.className}" with section "${r.sectionName}".` : "Class or section is missing.");
    return { ...r, errors, student: !errors.length && loginId.success && name.success && sectionId ? { loginId: loginId.data, name: name.data, sectionId } : undefined };
  });
}

export async function importStudents(actor: Actor, rows: RawRow[]) {
  const checked = await checkStudentRows(actor, rows);
  const problem = checked.find((r) => r.errors.length);
  if (problem) throw new UserError(`Row ${problem.row}: ${problem.errors[0]} Nothing was added. Upload the file again.`);
  const credentials = await addStudents(actor, checked.map((r) => r.student!));
  return credentials.map((c, i) => ({ ...c, group: `${checked[i]!.className} ${checked[i]!.sectionName}` }));
}
