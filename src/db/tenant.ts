import { eq, sql } from "drizzle-orm";
import { connect, type Tx } from "./connect";
import { withoutValues } from "./errors";
import { tenants } from "./schema";

export type { Tx };

/**
 * The only route to a college's data. Row-level security in PostgreSQL limits
 * everything inside `run` to this tenant. tenantId must come from a verified
 * session, never from a form, URL or request body.
 */
export function withTenant<T>(tenantId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
  return connect("cet_app").transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return run(tx);
  }).catch((e) => { throw withoutValues(e); });
}

/** Login needs a college before a session exists. The policy exposes only the row with this exact code. */
export function findTenantByCode(code: string) {
  return connect("cet_app").transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.login_code', ${code}, true)`);
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.code, code));
    return tenant;
  });
}
