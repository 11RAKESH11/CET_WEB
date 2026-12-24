import { and, asc, eq, isNull, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { withPlatform } from "@/db/platform";
import { academicYears, sections, subjects, teacherAssignments } from "@/db/schema";
import { withTenant, type Tx } from "@/db/tenant";
import { logPlatformAction, logUserAction } from "@/features/audit/service";
import { requireRole, type Actor, type PlatformActor } from "@/lib/auth/actor";
import { ForbiddenError } from "@/lib/errors";

/** Whose question bank is being worked on: one college's, or the shared bank. */
export type Scope = { area: "college"; actor: Actor } | { area: "platform"; actor: PlatformActor };

export type Bank = {
  tx: Tx;
  tenantId: string | null;
  personId: string;
  personName: string;
  subjects: { id: string; name: string }[];
  /** Limits a query to this bank's own rows. */
  own: (column: AnyPgColumn) => SQL;
  log: (action: string, detail?: Record<string, string | number>) => Promise<void>;
};

/** Teachers get only the subjects they teach this year. Students get nothing. */
export function inBank<T>(scope: Scope, run: (bank: Bank) => Promise<T>): Promise<T> {
  const all = (tx: Tx) => tx.select().from(subjects).orderBy(asc(subjects.name));
  if (scope.area === "platform") {
    const { actor } = scope;
    return withPlatform(async (tx) =>
      run({ tx, tenantId: null, personId: actor.adminId, personName: actor.name, subjects: await all(tx), own: (c) => isNull(c), log: (action, detail) => logPlatformAction(tx, actor, null, action, detail) }),
    );
  }
  const { actor } = scope;
  requireRole(actor, "college_admin", "teacher");
  return withTenant(actor.tenantId, async (tx) => {
    const allowed =
      actor.role === "college_admin"
        ? await all(tx)
        : await tx
            .selectDistinct({ id: subjects.id, name: subjects.name })
            .from(teacherAssignments)
            .innerJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
            .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
            .innerJoin(academicYears, eq(academicYears.id, sections.yearId))
            .where(and(eq(academicYears.isCurrent, true), eq(teacherAssignments.teacherId, actor.userId)))
            .orderBy(asc(subjects.name));
    return run({ tx, tenantId: actor.tenantId, personId: actor.userId, personName: actor.name, subjects: allowed, own: (c) => eq(c, actor.tenantId), log: (action, detail) => logUserAction(tx, actor, action, detail) });
  });
}

export function requireSubject(bank: Bank, subjectId: string) {
  if (!bank.subjects.some((s) => s.id === subjectId)) throw new ForbiddenError();
}
