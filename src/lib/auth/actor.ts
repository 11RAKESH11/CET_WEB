import { ForbiddenError } from "@/lib/errors";

export type Role = "college_admin" | "teacher" | "student";

/** A signed-in college member. Built only from a verified session. */
export type Actor = { tenantId: string; userId: string; name: string; loginId: string; role: Role };

/** A signed-in platform admin. */
export type PlatformActor = { adminId: string; name: string };

/** Every service function that changes or reads college data calls this first. */
export function requireRole(actor: Actor, ...allowed: Role[]) {
  if (!allowed.includes(actor.role)) throw new ForbiddenError();
}

export const homePath: Record<Role, string> = { college_admin: "/college", teacher: "/teacher", student: "/student" };
export const roleName: Record<Role, string> = { college_admin: "College admin", teacher: "Teacher", student: "Student" };
