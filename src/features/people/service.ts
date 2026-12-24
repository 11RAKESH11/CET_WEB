import { and, asc, count, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/errors";
import { classes, enrolments, guardianConsents, plans, sections, sessions, subjects, teacherAssignments, tenants, users } from "@/db/schema";
import { withTenant, type Tx } from "@/db/tenant";
import { requireRole, type Actor, type Role } from "@/lib/auth/actor";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { UserError } from "@/lib/errors";
import { currentYear, sectionsIn } from "@/features/academics/service";
import { logUserAction } from "@/features/audit/service";
import type { Credentials } from "@/features/tenants/service";

export const PAGE_SIZE = 50;

async function studentUsage(tx: Tx, tenantId: string) {
  const [plan] = await tx.select({ max: plans.maxStudents, name: plans.name }).from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).where(eq(tenants.id, tenantId));
  const [used] = await tx.select({ total: count() }).from(users).where(and(eq(users.role, "student"), eq(users.status, "active")));
  return { used: used!.total, max: plan!.max, planName: plan!.name };
}

/** Takes a lock for the rest of the transaction, so two uploads at once cannot pass the limit together. */
async function reserveStudents(tx: Tx, tenantId: string, adding: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${tenantId}, 0))`);
  const { used, max, planName } = await studentUsage(tx, tenantId);
  if (used + adding > max) throw new UserError(`The ${planName} plan allows ${max} students. You have ${used} and are adding ${adding}.`);
}

export function getOverview(actor: Actor) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    const [teachers] = await tx.select({ total: count() }).from(users).where(and(eq(users.role, "teacher"), eq(users.status, "active")));
    const year = await currentYear(tx);
    return { ...(await studentUsage(tx, actor.tenantId)), teachers: teachers!.total, year: year?.name, sections: year ? (await sectionsIn(tx, year.id)).length : 0 };
  });
}

export function listStudents(actor: Actor, filter: { search?: string; sectionId?: string; page?: number }) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    const year = await currentYear(tx);
    const term = filter.search?.trim().replace(/[\\%_]/g, "\\$&");
    const where = and(
      eq(users.role, "student"),
      term ? or(ilike(users.name, `%${term}%`), ilike(users.loginId, `%${term}%`)) : undefined,
      filter.sectionId ? eq(sections.id, filter.sectionId) : undefined,
    );
    const inYear = and(eq(enrolments.studentId, users.id), year ? eq(enrolments.yearId, year.id) : sql`false`);
    const rows = await tx
      .select({ id: users.id, name: users.name, loginId: users.loginId, status: users.status, sectionId: sections.id, sectionName: sections.name, className: classes.name })
      .from(users)
      .leftJoin(enrolments, inYear)
      .leftJoin(sections, eq(sections.id, enrolments.sectionId))
      .leftJoin(classes, eq(classes.id, sections.classId))
      .where(where)
      .orderBy(asc(users.loginId))
      .limit(PAGE_SIZE)
      .offset(((filter.page ?? 1) - 1) * PAGE_SIZE);
    const [total] = await tx.select({ total: count() }).from(users).leftJoin(enrolments, inYear).leftJoin(sections, eq(sections.id, enrolments.sectionId)).where(where);
    return { rows, total: total!.total };
  });
}

export function listStaff(actor: Actor) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    const staff = await tx.select({ id: users.id, name: users.name, loginId: users.loginId, role: users.role, status: users.status }).from(users).where(ne(users.role, "student")).orderBy(asc(users.name));
    const year = await currentYear(tx);
    const teaching = year
      ? await tx
          .select({ id: teacherAssignments.id, teacherId: teacherAssignments.teacherId, className: classes.name, sectionName: sections.name, subject: subjects.name })
          .from(teacherAssignments)
          .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
          .innerJoin(classes, eq(classes.id, sections.classId))
          .innerJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
          .where(eq(sections.yearId, year.id))
          .orderBy(asc(classes.name), asc(sections.name))
      : [];
    return staff.map((s) => ({ ...s, teaching: teaching.filter((t) => t.teacherId === s.id) }));
  });
}

export async function addStaff(actor: Actor, input: { name: string; loginId: string; role: Exclude<Role, "student"> }): Promise<Credentials> {
  requireRole(actor, "college_admin");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  try {
    await withTenant(actor.tenantId, async (tx) => {
      await tx.insert(users).values({ tenantId: actor.tenantId, ...input, passwordHash });
      await logUserAction(tx, actor, "staff.added", { loginId: input.loginId, role: input.role });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("Someone in your college already uses this staff ID.");
    throw e;
  }
  return { name: input.name, loginId: input.loginId, password };
}

export type NewStudent = { name: string; loginId: string; sectionId: string };

/** Adds everyone or no one. Passwords are returned once and never stored in readable form. */
export async function addStudents(actor: Actor, list: NewStudent[]): Promise<Credentials[]> {
  requireRole(actor, "college_admin");
  const prepared = await Promise.all(
    list.map(async (s) => {
      const password = temporaryPassword();
      return { ...s, password, passwordHash: await hashPassword(password) };
    }),
  );
  try {
    await withTenant(actor.tenantId, async (tx) => {
      const year = await currentYear(tx);
      if (!year) throw new UserError("Start an academic year first.");
      await reserveStudents(tx, actor.tenantId, prepared.length);
      const created = await tx
        .insert(users)
        .values(prepared.map((s) => ({ tenantId: actor.tenantId, role: "student" as const, loginId: s.loginId, name: s.name, passwordHash: s.passwordHash })))
        .returning({ id: users.id, loginId: users.loginId });
      const idOf = new Map(created.map((c) => [c.loginId, c.id]));
      await tx.insert(enrolments).values(prepared.map((s) => ({ tenantId: actor.tenantId, yearId: year.id, studentId: idOf.get(s.loginId)!, sectionId: s.sectionId })));
      await logUserAction(tx, actor, "students.added", { count: prepared.length });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("One of these roll numbers is already in use.");
    if (isForeignKeyViolation(e)) throw new UserError("One of these sections does not exist in the current year.");
    throw e;
  }
  return prepared.map(({ name, loginId, password }) => ({ name, loginId, password }));
}

export async function moveStudent(actor: Actor, studentId: string, sectionId: string) {
  requireRole(actor, "college_admin");
  await withTenant(actor.tenantId, async (tx) => {
    const [student] = await tx.select().from(users).where(and(eq(users.id, studentId), eq(users.role, "student")));
    const year = await currentYear(tx);
    const [section] = year ? await tx.select().from(sections).where(and(eq(sections.id, sectionId), eq(sections.yearId, year.id))) : [];
    if (!student || !year || !section) throw new UserError("Choose a student and a section from the current year.");
    await tx
      .insert(enrolments)
      .values({ tenantId: actor.tenantId, yearId: year.id, studentId, sectionId })
      .onConflictDoUpdate({ target: [enrolments.tenantId, enrolments.studentId, enrolments.yearId], set: { sectionId } });
    await logUserAction(tx, actor, "student.moved", { loginId: student.loginId, section: section.name });
  });
}

export async function setUserStatus(actor: Actor, userId: string, status: "active" | "disabled") {
  requireRole(actor, "college_admin");
  if (userId === actor.userId) throw new UserError("You cannot turn off your own account.");
  await withTenant(actor.tenantId, async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (!user) throw new UserError("This person no longer exists.");
    if (user.status === status) return;
    if (user.loginId.startsWith("erased-")) throw new UserError("This student's details were erased.");
    if (status === "active" && user.role === "student") await reserveStudents(tx, actor.tenantId, 1);
    await tx.update(users).set({ status }).where(eq(users.id, userId));
    if (status === "disabled") await tx.delete(sessions).where(eq(sessions.userId, userId));
    await logUserAction(tx, actor, status === "active" ? "account.turned_on" : "account.turned_off", { loginId: user.loginId });
  });
}

/** Removes who the student was. Their marks stay in the class averages, without a name. */
export async function eraseStudent(actor: Actor, studentId: string) {
  requireRole(actor, "college_admin");
  const passwordHash = await hashPassword(temporaryPassword());
  await withTenant(actor.tenantId, async (tx) => {
    const [student] = await tx.select().from(users).where(and(eq(users.id, studentId), eq(users.role, "student"))).for("update");
    if (!student) throw new UserError("This student no longer exists.");
    if (student.status !== "disabled") throw new UserError("Turn off the account first.");
    const loginId = `erased-${student.id.slice(0, 13)}`;
    await tx.update(users).set({ name: "Erased student", loginId, passwordHash }).where(eq(users.id, studentId));
    await tx.delete(guardianConsents).where(eq(guardianConsents.studentId, studentId));
    await logUserAction(tx, actor, "student.erased", { loginId });
  });
}

/** Signs the person out everywhere. They must choose a new password at the next login. */
export async function resetPassword(actor: Actor, userId: string): Promise<Credentials> {
  requireRole(actor, "college_admin");
  if (userId === actor.userId) throw new UserError("Use Change password for your own account.");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  return withTenant(actor.tenantId, async (tx) => {
    const [user] = await tx.update(users).set({ passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(eq(users.id, userId)).returning();
    if (!user) throw new UserError("This person no longer exists.");
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await logUserAction(tx, actor, "password.reset", { loginId: user.loginId });
    return { name: user.name, loginId: user.loginId, password };
  });
}

export async function assignTeacher(actor: Actor, input: { teacherId: string; sectionId: string; subjectId: string }) {
  requireRole(actor, "college_admin");
  try {
    await withTenant(actor.tenantId, async (tx) => {
      const [teacher] = await tx.select().from(users).where(and(eq(users.id, input.teacherId), eq(users.role, "teacher")));
      if (!teacher) throw new UserError("Choose a teacher from the list.");
      await tx.insert(teacherAssignments).values({ tenantId: actor.tenantId, ...input });
      await logUserAction(tx, actor, "teacher.assigned", { loginId: teacher.loginId, subject: input.subjectId });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("This teacher already has that subject and section.");
    if (isForeignKeyViolation(e)) throw new UserError("Choose a section and subject from the list.");
    throw e;
  }
}

export async function unassignTeacher(actor: Actor, assignmentId: string) {
  requireRole(actor, "college_admin");
  await withTenant(actor.tenantId, async (tx) => {
    const [row] = await tx.delete(teacherAssignments).where(eq(teacherAssignments.id, assignmentId)).returning();
    if (row) await logUserAction(tx, actor, "teacher.unassigned", { subject: row.subjectId });
  });
}

export function findTakenLoginIds(actor: Actor, loginIds: string[]) {
  requireRole(actor, "college_admin");
  if (!loginIds.length) return Promise.resolve(new Set<string>());
  return withTenant(actor.tenantId, async (tx) => new Set((await tx.select({ loginId: users.loginId }).from(users).where(inArray(users.loginId, loginIds))).map((r) => r.loginId)));
}
