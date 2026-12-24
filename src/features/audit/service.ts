import { desc, eq } from "drizzle-orm";
import { withPlatform } from "@/db/platform";
import { auditLogs, tenants } from "@/db/schema";
import { withTenant, type Tx } from "@/db/tenant";
import { requireRole, type Actor, type PlatformActor } from "@/lib/auth/actor";

type Detail = Record<string, string | number>;

/** Call inside the same transaction as the change, so both succeed or neither does. */
export async function logUserAction(tx: Tx, actor: Actor, action: string, detail: Detail = {}) {
  await tx.insert(auditLogs).values({ tenantId: actor.tenantId, actorType: "user", actorId: actor.userId, actorName: actor.name, action, detail });
}

export async function logPlatformAction(tx: Tx, actor: PlatformActor, tenantId: string | null, action: string, detail: Detail = {}) {
  await tx.insert(auditLogs).values({ tenantId, actorType: "platform", actorId: actor.adminId, actorName: actor.name, action, detail });
}

export function listTenantAudit(actor: Actor) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, (tx) => tx.select().from(auditLogs).orderBy(desc(auditLogs.at)).limit(200));
}

export function listPlatformAudit() {
  return withPlatform(async (tx) => {
    const rows = await tx.select().from(auditLogs).leftJoin(tenants, eq(tenants.id, auditLogs.tenantId)).orderBy(desc(auditLogs.at)).limit(200);
    return rows.map((r) => ({ ...r.audit_logs, tenantName: r.tenants?.name ?? "" }));
  });
}
