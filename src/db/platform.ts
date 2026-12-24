import { sql } from "drizzle-orm";
import { connect, type Tx } from "./connect";
import { withoutValues } from "./errors";

/**
 * Platform-admin work. This database role can manage colleges but has no
 * permission to read student names, logins or class data.
 */
export function withPlatform<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return connect("cet_platform").transaction(run).catch((e) => { throw withoutValues(e); });
}

/** Lets a platform transaction add rows that belong to one college. */
export async function actOnTenant(tx: Tx, tenantId: string) {
  await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
}
