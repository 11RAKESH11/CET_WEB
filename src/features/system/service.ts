import { createHash } from "node:crypto";
import { desc, gt, sql } from "drizzle-orm";
import { withPlatform } from "@/db/platform";
import { findTenantByCode } from "@/db/tenant";
import { appErrors, backupStatus } from "@/db/schema";

const waiting = new Map<string, { route: string; message: string; total: number }>();
let timer: NodeJS.Timeout | undefined;

/** Written every few seconds, so that a burst of errors does not become a burst of writes. */
export async function flushErrors() {
  timer = undefined;
  const rows = [...waiting].map(([fingerprint, e]) => ({ fingerprint, ...e }));
  waiting.clear();
  if (!rows.length) return;
  await withPlatform((tx) => tx.insert(appErrors).values(rows).onConflictDoUpdate({ target: appErrors.fingerprint, set: { total: sql`${appErrors.total} + excluded.total`, lastAt: sql`now()` } }))
    .catch((e) => console.error("The error list could not be saved:", e instanceof Error ? e.name : e));
}

export function recordError(error: unknown, route: string) {
  const e = error as { message?: string; name?: string; cause?: { message?: string; code?: string } };
  const text = [e?.name, e?.message, e?.cause?.code, e?.cause?.message].filter(Boolean).join(": ");
  // Quoted parts and long numbers can come from what a person typed.
  const message = text.replace(/"[^"]*"|'[^']*'/g, "…").replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d{3,}/g, "…").slice(0, 400) || "Unknown error";
  const fingerprint = createHash("sha256").update(`${route}\n${message}`).digest("hex").slice(0, 32);
  const seen = waiting.get(fingerprint);
  if (seen) seen.total++;
  else if (waiting.size < 100) waiting.set(fingerprint, { route, message, total: 1 });
  timer ??= setTimeout(flushErrors, 3000);
  timer.unref();
}

export type BackupHealth = { ok: boolean; text: string };
export async function getBackupHealth(): Promise<BackupHealth> {
  const [b] = await withPlatform((tx) => tx.select().from(backupStatus));
  const old = (at: Date, hours: number) => Date.now() - at.getTime() > hours * 3600_000;
  if (!b || old(b.checkedAt, 1)) return { ok: false, text: "Backups are not running." };
  if (!b.lastBackupAt || old(b.lastBackupAt, 27)) return { ok: false, text: "No backup in the last day." };
  if (!b.archiving) return { ok: false, text: "The latest changes are not reaching the backup storage." };
  if (b.diskFreePercent < 15) return { ok: false, text: `Only ${b.diskFreePercent}% of the disk is free.` };
  return { ok: true, text: `Working. ${b.diskFreePercent}% of the disk is free.` };
}

/** For an outside service that sends an email when an address stops answering "ok". */
export const checks: Record<string, () => Promise<boolean>> = {
  app: async () => (await findTenantByCode("-")) === undefined,
  backup: async () => (await getBackupHealth()).ok,
  errors: async () => !(await withPlatform((tx) => tx.select({ f: appErrors.fingerprint }).from(appErrors).where(gt(appErrors.lastAt, sql`now() - interval '10 minutes'`)).limit(1))).length,
};

export async function getSystem() {
  const [backup, rest] = await Promise.all([
    getBackupHealth(),
    withPlatform(async (tx) => {
      const [size] = await tx.execute<{ bytes: string }>(sql`select pg_database_size(current_database()) as bytes`);
      const [last] = await tx.select({ at: backupStatus.lastBackupAt }).from(backupStatus);
      return { bytes: Number(size!.bytes), lastBackupAt: last?.at, errors: await tx.select().from(appErrors).where(gt(appErrors.lastAt, sql`now() - interval '30 days'`)).orderBy(desc(appErrors.lastAt)).limit(50) };
    }),
  ]);
  return { backup, ...rest };
}
