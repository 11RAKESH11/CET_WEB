import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { academicYears, classes, collegeSettings, enrolments, guardianConsents, sections, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { logUserAction } from "@/features/audit/service";
import { requireRole, type Actor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";

/** Counts for the whole college, and the students of one section. */
export function getConsent(actor: Actor, sectionId?: string) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    const [settings] = await tx.select().from(collegeSettings);
    const [totals] = await tx
      .select({ students: sql<number>`count(*)::int`, recorded: sql<number>`count(${guardianConsents.id})::int` })
      .from(users).leftJoin(guardianConsents, eq(guardianConsents.studentId, users.id)).where(and(eq(users.role, "student"), eq(users.status, "active")));
    const list = await tx
      .select({ id: sections.id, name: sql<string>`${classes.name} || ' ' || ${sections.name}`, missing: sql<number>`(count(${users.id}) filter (where ${guardianConsents.id} is null))::int` })
      .from(sections).innerJoin(classes, eq(classes.id, sections.classId)).innerJoin(academicYears, and(eq(academicYears.id, sections.yearId), eq(academicYears.isCurrent, true)))
      .leftJoin(enrolments, eq(enrolments.sectionId, sections.id)).leftJoin(users, and(eq(users.id, enrolments.studentId), eq(users.status, "active"))).leftJoin(guardianConsents, eq(guardianConsents.studentId, users.id))
      .groupBy(sections.id, classes.name, sections.name).orderBy(asc(classes.name), asc(sections.name));
    const section = list.find((s) => s.id === sectionId) ?? list.find((s) => s.missing) ?? list[0];
    const students = section
      ? await tx.select({ id: users.id, name: users.name, loginId: users.loginId, signedOn: guardianConsents.signedOn, recordedBy: guardianConsents.recordedBy })
          .from(enrolments).innerJoin(users, and(eq(users.id, enrolments.studentId), eq(users.status, "active"))).leftJoin(guardianConsents, eq(guardianConsents.studentId, users.id))
          .where(eq(enrolments.sectionId, section.id)).orderBy(asc(users.loginId))
      : [];
    return { required: settings?.consentRequired ?? false, total: totals!.students, recorded: totals!.recorded, sections: list, section, students };
  });
}

export async function recordConsent(actor: Actor, studentIds: string[], signedOn: string): Promise<number> {
  requireRole(actor, "college_admin");
  if (signedOn > new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) throw new UserError("The date on the forms cannot be in the future.");
  return withTenant(actor.tenantId, async (tx) => {
    const found = await tx.select({ id: users.id }).from(users).where(and(inArray(users.id, studentIds), eq(users.role, "student")));
    if (found.length !== new Set(studentIds).size) throw new UserError("Choose students from the list.");
    const added = await tx.insert(guardianConsents).values(found.map(({ id }) => ({ tenantId: actor.tenantId, studentId: id, signedOn, recordedBy: actor.name }))).onConflictDoNothing().returning({ id: guardianConsents.id });
    if (added.length) await logUserAction(tx, actor, "consent.recorded", { count: added.length });
    return added.length;
  });
}

export async function withdrawConsent(actor: Actor, studentId: string) {
  requireRole(actor, "college_admin");
  await withTenant(actor.tenantId, async (tx) => {
    const [row] = await tx.delete(guardianConsents).where(eq(guardianConsents.studentId, studentId)).returning();
    if (!row) return;
    const [student] = await tx.select({ loginId: users.loginId }).from(users).where(eq(users.id, studentId));
    await logUserAction(tx, actor, "consent.withdrawn", { loginId: student!.loginId });
  });
}

export async function setConsentRequired(actor: Actor, consentRequired: boolean) {
  requireRole(actor, "college_admin");
  await withTenant(actor.tenantId, async (tx) => {
    await tx.insert(collegeSettings).values({ tenantId: actor.tenantId, consentRequired }).onConflictDoUpdate({ target: collegeSettings.tenantId, set: { consentRequired } });
    await logUserAction(tx, actor, consentRequired ? "consent.required" : "consent.optional");
  });
}
