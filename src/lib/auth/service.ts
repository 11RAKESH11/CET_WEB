import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { withPlatform } from "@/db/platform";
import { logPlatformAction } from "@/features/audit/service";
import { platformAdmins, platformSessions, sessions, tenants, users } from "@/db/schema";
import { findTenantByCode, withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import type { Actor, PlatformActor } from "./actor";
import { matchingStep, newTotpSecret } from "./totp";
import { checkNewPassword, hashPassword, verifyNothing, verifyPassword } from "./password";

export const SESSION_HOURS = 12;
// Limits count per account. A whole college can share one Wi-Fi address, so an
// address limit would lock out everybody. The lock is short so that nobody can
// keep a classmate out of a test.
const MAX_FAILURES = 8;
const LOCK_MINUTES = 2;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const expiry = () => new Date(Date.now() + SESSION_HOURS * 3600_000);
const isLocked = (until: Date | null) => !!until && until > new Date();

const WRONG = "The details do not match. Check them and try again.";
const LOCKED = `Too many wrong passwords. Wait ${LOCK_MINUTES} minutes and try again.`;

const failure = (count: typeof users.failedLogins | typeof platformAdmins.failedLogins) => ({
  failedLogins: sql`case when ${count} + 1 >= ${MAX_FAILURES} then 0 else ${count} + 1 end`,
  lockedUntil: sql`case when ${count} + 1 >= ${MAX_FAILURES} then now() + make_interval(mins => ${LOCK_MINUTES}) else null end`,
});

/** Returns a session token for the cookie. */
export async function loginUser(input: { code: string; loginId: string; password: string }): Promise<string> {
  const tenant = await findTenantByCode(input.code.trim().toLowerCase());
  if (!tenant) {
    await verifyNothing(input.password);
    throw new UserError(WRONG);
  }
  const loginId = input.loginId.trim().toLowerCase();
  const [user] = await withTenant(tenant.id, (tx) => tx.select().from(users).where(eq(users.loginId, loginId)));
  if (!user) {
    await verifyNothing(input.password);
    throw new UserError(WRONG);
  }
  if (isLocked(user.lockedUntil)) throw new UserError(LOCKED);
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await withTenant(tenant.id, (tx) => tx.update(users).set(failure(users.failedLogins)).where(eq(users.id, user.id)));
    throw new UserError(WRONG);
  }
  // Said only after a correct password, so it reveals nothing to a stranger.
  if (tenant.status !== "active") throw new UserError("Your college's access is paused. Contact your college office.");
  if (user.status !== "active") throw new UserError("Your account is turned off. Contact your college office.");

  const token = randomBytes(32).toString("base64url");
  await withTenant(tenant.id, async (tx) => {
    await tx.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(and(eq(sessions.userId, user.id), lt(sessions.expiresAt, new Date())));
    await tx.insert(sessions).values({ tokenHash: sha256(token), tenantId: tenant.id, userId: user.id, expiresAt: expiry() });
  });
  // The college ID only says where to look; the random part must match a session there.
  return `${tenant.id}.${token}`;
}

function parseToken(value: string | undefined) {
  const match = value?.match(/^([0-9a-f-]{36})\.([\w-]{43})$/);
  return match ? { tenantId: match[1]!, hash: sha256(match[2]!) } : undefined;
}

export type SessionInfo = { actor: Actor; tenantName: string; tenantCode: string; mustChangePassword: boolean; expiresAt: Date };

export async function readSession(cookie: string | undefined): Promise<SessionInfo | undefined> {
  const token = parseToken(cookie);
  if (!token) return;
  const [row] = await withTenant(token.tenantId, (tx) =>
    tx
      .select({ user: users, tenant: tenants, expiresAt: sessions.expiresAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .innerJoin(tenants, eq(tenants.id, sessions.tenantId))
      .where(and(eq(sessions.tokenHash, token.hash), gt(sessions.expiresAt, new Date()), eq(users.status, "active"), eq(tenants.status, "active"))),
  );
  if (!row) return;
  const { user, tenant } = row;
  return {
    actor: { tenantId: tenant.id, userId: user.id, name: user.name, loginId: user.loginId, role: user.role },
    tenantName: tenant.name,
    tenantCode: tenant.code,
    mustChangePassword: user.mustChangePassword,
    expiresAt: row.expiresAt,
  };
}

/** Starting a test begins a fresh 12 hours, so the sign-in cannot run out halfway through. */
export async function renewSession(cookie: string | undefined) {
  const token = parseToken(cookie);
  if (token) await withTenant(token.tenantId, (tx) => tx.update(sessions).set({ expiresAt: expiry() }).where(eq(sessions.tokenHash, token.hash)));
}

export async function endSession(cookie: string | undefined) {
  const token = parseToken(cookie);
  if (token) await withTenant(token.tenantId, (tx) => tx.delete(sessions).where(eq(sessions.tokenHash, token.hash)));
}

/** Signs out every other device. */
export async function changePassword(actor: Actor, cookie: string | undefined, current: string, next: string) {
  const [user] = await withTenant(actor.tenantId, (tx) => tx.select().from(users).where(eq(users.id, actor.userId)));
  if (!user || !(await verifyPassword(user.passwordHash, current))) throw new UserError("The current password is wrong.");
  if (current === next) throw new UserError("Choose a password different from the current one.");
  checkNewPassword(next, user.loginId);
  const passwordHash = await hashPassword(next);
  await withTenant(actor.tenantId, async (tx) => {
    await tx.update(users).set({ passwordHash, mustChangePassword: false }).where(eq(users.id, actor.userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, actor.userId), ne(sessions.tokenHash, parseToken(cookie)?.hash ?? "")));
  });
}

/** Platform admins need a code from their phone too. Only a developer's own computer may skip setting it up. */
const twoStepNeeded = (admin: { totpSecret: string | null }) => !!admin.totpSecret || process.env.NODE_ENV === "production";

/** The session this starts opens nothing until `verifyPlatformCode` accepts a code. */
export async function loginPlatform(input: { loginId: string; password: string }): Promise<string> {
  const [admin] = await withPlatform((tx) => tx.select().from(platformAdmins).where(eq(platformAdmins.loginId, input.loginId.trim().toLowerCase())));
  if (!admin) {
    await verifyNothing(input.password);
    throw new UserError(WRONG);
  }
  if (isLocked(admin.lockedUntil)) throw new UserError(LOCKED);
  if (!(await verifyPassword(admin.passwordHash, input.password))) {
    await withPlatform((tx) => tx.update(platformAdmins).set(failure(platformAdmins.failedLogins)).where(eq(platformAdmins.id, admin.id)));
    throw new UserError(WRONG);
  }
  const token = randomBytes(32).toString("base64url");
  await withPlatform(async (tx) => {
    await tx.update(platformAdmins).set({ failedLogins: 0, lockedUntil: null }).where(eq(platformAdmins.id, admin.id));
    await tx.delete(platformSessions).where(lt(platformSessions.expiresAt, new Date()));
    await tx.insert(platformSessions).values({ tokenHash: sha256(token), adminId: admin.id, expiresAt: expiry(), verified: !twoStepNeeded(admin), newSecret: admin.totpSecret ? null : newTotpSecret() });
  });
  return token;
}

/** Anyone whose password was right. `actor` is there only after the second step. */
export async function readPlatformStep(token: string | undefined): Promise<{ actor?: PlatformActor; newSecret?: string; loginId: string } | undefined> {
  if (!token) return;
  const [row] = await withPlatform((tx) =>
    tx
      .select({ adminId: platformAdmins.id, name: platformAdmins.name, loginId: platformAdmins.loginId, verified: platformSessions.verified, newSecret: platformSessions.newSecret, secret: platformAdmins.totpSecret })
      .from(platformSessions)
      .innerJoin(platformAdmins, eq(platformAdmins.id, platformSessions.adminId))
      .where(and(eq(platformSessions.tokenHash, sha256(token)), gt(platformSessions.expiresAt, new Date()))),
  );
  if (!row) return;
  return { actor: row.verified ? { adminId: row.adminId, name: row.name } : undefined, newSecret: row.secret ? undefined : (row.newSecret ?? undefined), loginId: row.loginId };
}
export const readPlatformSession = async (token: string | undefined) => (await readPlatformStep(token))?.actor;

/** Wrong codes count towards the same lock as wrong passwords. */
export async function verifyPlatformCode(token: string | undefined, code: string) {
  const problem = await withPlatform(async (tx) => {
    const [row] = await tx
      .select({ admin: platformAdmins, newSecret: platformSessions.newSecret }).from(platformSessions).innerJoin(platformAdmins, eq(platformAdmins.id, platformSessions.adminId))
      .where(and(eq(platformSessions.tokenHash, sha256(token ?? "")), gt(platformSessions.expiresAt, new Date()))).for("update", { of: platformAdmins });
    if (!row) return "Your sign-in has ended. Sign in again.";
    const { admin } = row;
    if (isLocked(admin.lockedUntil)) return LOCKED.replace("passwords", "codes");
    const secret = admin.totpSecret ?? row.newSecret;
    const step = secret ? matchingStep(secret, code, admin.totpStep) : undefined;
    if (!secret || !step) {
      await tx.update(platformAdmins).set(failure(platformAdmins.failedLogins)).where(eq(platformAdmins.id, admin.id));
      return "This code is wrong or was used already. Wait for the next one and try again.";
    }
    await tx.update(platformAdmins).set({ totpSecret: secret, totpStep: step, failedLogins: 0, lockedUntil: null }).where(eq(platformAdmins.id, admin.id));
    await tx.update(platformSessions).set({ verified: true, newSecret: null }).where(eq(platformSessions.tokenHash, sha256(token!)));
    if (!admin.totpSecret) {
      // Sessions from before the setup were never checked by phone.
      await tx.delete(platformSessions).where(and(eq(platformSessions.adminId, admin.id), ne(platformSessions.tokenHash, sha256(token!))));
      await logPlatformAction(tx, { adminId: admin.id, name: admin.name }, null, "platform.two_step_on");
    }
  });
  // Thrown outside the transaction, so that the failed try stays counted.
  if (problem) throw new UserError(problem);
}

export async function endPlatformSession(token: string | undefined) {
  if (token) await withPlatform((tx) => tx.delete(platformSessions).where(eq(platformSessions.tokenHash, sha256(token))));
}
