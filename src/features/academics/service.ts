import { and, asc, count, eq } from "drizzle-orm";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/errors";
import { academicYears, classes, enrolments, sections, subjects, teacherAssignments, users } from "@/db/schema";
import { withTenant, type Tx } from "@/db/tenant";
import { requireRole, type Actor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";
import { logUserAction } from "@/features/audit/service";

const tidy = (value: string, label: string) => {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > 40) throw new UserError(`${label}: enter 1 to 40 characters.`);
  return name;
};

export async function currentYear(tx: Tx) {
  const [year] = await tx.select().from(academicYears).where(eq(academicYears.isCurrent, true));
  return year;
}

/** Starting a year keeps earlier classes and enrolments as history. */
export async function startYear(actor: Actor, rawName: string) {
  requireRole(actor, "college_admin");
  const name = tidy(rawName, "Academic year");
  try {
    await withTenant(actor.tenantId, async (tx) => {
      await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.isCurrent, true));
      await tx.insert(academicYears).values({ tenantId: actor.tenantId, name, isCurrent: true });
      await logUserAction(tx, actor, "year.started", { name });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("This academic year already exists.");
    throw e;
  }
}

export async function addClass(actor: Actor, rawName: string) {
  requireRole(actor, "college_admin");
  const name = tidy(rawName, "Class");
  try {
    await withTenant(actor.tenantId, async (tx) => {
      const year = await currentYear(tx);
      if (!year) throw new UserError("Start an academic year first.");
      await tx.insert(classes).values({ tenantId: actor.tenantId, yearId: year.id, name });
      await logUserAction(tx, actor, "class.added", { name });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("This class already exists.");
    throw e;
  }
}

export async function addSection(actor: Actor, classId: string, rawName: string) {
  requireRole(actor, "college_admin");
  const name = tidy(rawName, "Section");
  try {
    await withTenant(actor.tenantId, async (tx) => {
      const [parent] = await tx.select().from(classes).where(eq(classes.id, classId));
      if (!parent) throw new UserError("This class no longer exists.");
      await tx.insert(sections).values({ tenantId: actor.tenantId, yearId: parent.yearId, classId, name });
      await logUserAction(tx, actor, "section.added", { class: parent.name, name });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("This section already exists.");
    throw e;
  }
}

async function removeEmpty(actor: Actor, action: string, run: (tx: Tx) => Promise<{ name: string }[]>) {
  requireRole(actor, "college_admin");
  try {
    await withTenant(actor.tenantId, async (tx) => {
      const [row] = await run(tx);
      if (row) await logUserAction(tx, actor, action, { name: row.name });
    });
  } catch (e) {
    if (isForeignKeyViolation(e)) throw new UserError("Only an empty class or section can be removed. Move its students, teachers and sections first.");
    throw e;
  }
}
export const removeClass = (actor: Actor, id: string) =>
  removeEmpty(actor, "class.removed", (tx) => tx.delete(classes).where(eq(classes.id, id)).returning({ name: classes.name }));
export const removeSection = (actor: Actor, id: string) =>
  removeEmpty(actor, "section.removed", (tx) => tx.delete(sections).where(eq(sections.id, id)).returning({ name: sections.name }));

export type SectionRow = { id: string; name: string; classId: string; className: string; students: number };

export async function sectionsIn(tx: Tx, yearId: string): Promise<SectionRow[]> {
  return tx
    .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name, students: count(users.id) })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(enrolments, eq(enrolments.sectionId, sections.id))
    .leftJoin(users, and(eq(users.id, enrolments.studentId), eq(users.status, "active")))
    .where(eq(sections.yearId, yearId))
    .groupBy(sections.id, classes.id)
    .orderBy(asc(classes.name), asc(sections.name));
}

export function getStructure(actor: Actor) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    const year = await currentYear(tx);
    if (!year) return { year: undefined, classes: [], sections: [] };
    return {
      year,
      classes: await tx.select().from(classes).where(eq(classes.yearId, year.id)).orderBy(asc(classes.name)),
      sections: await sectionsIn(tx, year.id),
    };
  });
}

export const listSubjects = (actor: Actor) => withTenant(actor.tenantId, (tx) => tx.select().from(subjects).orderBy(asc(subjects.name)));

/** Teachers see the sections they teach this year, and nothing else. */
export function getTeaching(actor: Actor) {
  requireRole(actor, "teacher");
  return withTenant(actor.tenantId, async (tx) => {
    const year = await currentYear(tx);
    if (!year) return [];
    return tx
      .select({ sectionId: sections.id, className: classes.name, sectionName: sections.name, subject: subjects.name })
      .from(teacherAssignments)
      .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .innerJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
      .where(and(eq(teacherAssignments.teacherId, actor.userId), eq(sections.yearId, year.id)))
      .orderBy(asc(classes.name), asc(sections.name));
  });
}

export function getTaughtSection(actor: Actor, sectionId: string) {
  requireRole(actor, "teacher");
  return withTenant(actor.tenantId, async (tx) => {
    const [section] = await tx
      .select({ name: sections.name, className: classes.name })
      .from(teacherAssignments)
      .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(and(eq(teacherAssignments.teacherId, actor.userId), eq(sections.id, sectionId)))
      .limit(1);
    if (!section) return;
    const students = await tx
      .select({ id: users.id, name: users.name, loginId: users.loginId })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.studentId))
      .where(and(eq(enrolments.sectionId, sectionId), eq(users.status, "active")))
      .orderBy(asc(users.loginId));
    return { ...section, students };
  });
}

export function getOwnEnrolment(actor: Actor) {
  requireRole(actor, "student");
  return withTenant(actor.tenantId, async (tx) => {
    const [row] = await tx
      .select({ year: academicYears.name, className: classes.name, sectionName: sections.name })
      .from(enrolments)
      .innerJoin(academicYears, and(eq(academicYears.id, enrolments.yearId), eq(academicYears.isCurrent, true)))
      .innerJoin(sections, eq(sections.id, enrolments.sectionId))
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(eq(enrolments.studentId, actor.userId));
    return row;
  });
}
