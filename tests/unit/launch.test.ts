import { eq, sql } from "drizzle-orm";
import JSZip from "jszip";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { pgCode } from "@/db/errors";
import { withPlatform } from "@/db/platform";
import { users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { getConsent, recordConsent, setConsentRequired, withdrawConsent } from "@/features/people/consent";
import { parseStudentFile } from "@/features/people/import";
import { eraseStudent, listStudents, setUserStatus } from "@/features/people/service";
import { checks, flushErrors, getBackupHealth, recordError } from "@/features/system/service";
import { startAttempt } from "@/features/tests/attempts";
import { loginPlatform, readPlatformSession, readPlatformStep, verifyPlatformCode } from "@/lib/auth/service";
import { currentStep, totpCode } from "@/lib/auth/totp";
import { makeCollege, makePlatformAdmin, makeTest, owner, takeTest } from "./helpers";

afterAll(() => owner.end());
const PASSWORD = "platform-pass-1";

describe("two-step sign-in for platform admins", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("makes the codes that phone apps make (RFC 6238 examples)", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code);
  });
  it("gives a password alone nothing, and accepts each code once", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const admin = await makePlatformAdmin(PASSWORD);
    const older = await loginPlatform({ loginId: admin.loginId, password: PASSWORD });
    const first = await loginPlatform({ loginId: admin.loginId, password: PASSWORD });
    expect(await readPlatformSession(first)).toBeUndefined();
    const secret = (await readPlatformStep(first))!.newSecret!;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    await expect(verifyPlatformCode(first, "12345")).rejects.toThrow("wrong or was used");
    const code = totpCode(secret, currentStep());
    await verifyPlatformCode(first, code);
    expect((await readPlatformSession(first))!.adminId).toBe(admin.adminId);
    expect(await readPlatformStep(older)).toBeUndefined();

    const second = await loginPlatform({ loginId: admin.loginId, password: PASSWORD });
    expect(await readPlatformStep(second)).toEqual({ actor: undefined, newSecret: undefined, loginId: admin.loginId }); // the secret is never shown again
    await expect(verifyPlatformCode(second, code)).rejects.toThrow("used already");
    await verifyPlatformCode(second, totpCode(secret, currentStep() + 1));
    expect(await readPlatformSession(second)).toBeDefined();
  });
  it("locks after 8 wrong codes", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const admin = await makePlatformAdmin(PASSWORD);
    const token = await loginPlatform({ loginId: admin.loginId, password: PASSWORD });
    const secret = (await readPlatformStep(token))!.newSecret!;
    for (let i = 0; i < 8; i++) await expect(verifyPlatformCode(token, "abc")).rejects.toThrow("wrong");
    await expect(verifyPlatformCode(token, totpCode(secret, currentStep()))).rejects.toThrow("Too many wrong codes");
    await expect(verifyPlatformCode("nobody", "123456")).rejects.toThrow("has ended");
  });
});

describe("consent and erasing", () => {
  let c: Awaited<ReturnType<typeof makeCollege>>, other: typeof c;
  beforeAll(async () => {
    const platform = await makePlatformAdmin();
    c = await makeCollege(platform);
    other = await makeCollege(platform);
  });
  it("can be required before a test, without stopping a test that is running", async () => {
    const { testId } = await makeTest(c);
    const start = () => startAttempt(c.student, { testId, device: "device-one", code: "", takeOver: false });
    await setConsentRequired(c.admin, true);
    await expect(start()).rejects.toThrow("has not recorded your guardian's consent");
    await expect(recordConsent(c.admin, [other.studentId], "2026-06-01")).rejects.toThrow("Choose students");
    await expect(recordConsent(c.admin, [c.studentId], "2199-01-01")).rejects.toThrow("future");
    await expect(recordConsent(c.teacher, [c.studentId], "2026-06-01")).rejects.toThrow("permission");
    expect(await recordConsent(c.admin, [c.studentId], "2026-06-01")).toBe(1);
    expect(await recordConsent(c.admin, [c.studentId], "2026-06-02")).toBe(0); // already there
    expect(await getConsent(c.admin)).toMatchObject({ required: true, total: 1, recorded: 1, students: [{ signedOn: "2026-06-01" }] });
    expect((await start()).kind).toBe("started");
    await withdrawConsent(c.admin, c.studentId);
    expect((await start()).kind).toBe("started"); // reopening the page
    expect((await getConsent(c.admin)).recorded).toBe(0);
    expect((await getConsent(other.admin)).required).toBe(false);
  });
  it("erases who a student was and keeps the marks", async () => {
    const { attemptId } = await takeTest(other);
    await recordConsent(other.admin, [other.studentId], "2026-06-01");
    await expect(eraseStudent(other.admin, other.studentId)).rejects.toThrow("Turn off the account first");
    await setUserStatus(other.admin, other.studentId, "disabled");
    await expect(eraseStudent(c.admin, other.studentId)).rejects.toThrow("no longer exists");
    await expect(eraseStudent(other.admin, other.teacherId)).rejects.toThrow("no longer exists");
    await eraseStudent(other.admin, other.studentId);
    const [row] = (await listStudents(other.admin, {})).rows;
    expect([row!.name, row!.loginId.startsWith("erased-")]).toEqual(["Erased student", true]);
    expect((await owner`select 1 from attempts where id = ${attemptId}`).length).toBe(1);
    expect((await owner`select 1 from guardian_consents where tenant_id = ${other.id}`).length).toBe(0);
    await expect(setUserStatus(other.admin, other.studentId, "active")).rejects.toThrow("were erased");
  });
  it("does not put a person's details in an error", async () => {
    const values = { tenantId: c.id, role: "student" as const, loginId: "s1", name: "Private Person", passwordHash: "SECRET-HASH" };
    const caught: Error[] = [];
    await withTenant(c.id, (tx) => tx.insert(users).values(values)).catch((e) => caught.push(e));
    await withPlatform((tx) => tx.select().from(users).where(eq(users.name, "Private Person"))).catch((e) => caught.push(e));
    expect(caught.map((e) => [e.message.startsWith("Failed query"), pgCode(e)])).toEqual([[true, "23505"], [true, "42501"]]);
    const { inspect } = await import("node:util");
    for (const e of caught) expect(inspect(e, { depth: 10, showHidden: true })).not.toMatch(/Private Person|SECRET-HASH|\(s1\)|, s1/);
  });
});

describe("monitoring", () => {
  it("counts errors by kind and leaves out what people typed", async () => {
    await owner`delete from app_errors`;
    expect(await checks.errors!()).toBe(true);
    for (const n of [1234, 5678]) recordError(new Error(`Bad value "Asha Rao" for 9876${n}`), "/tests/[id]");
    await flushErrors();
    recordError(new Error('Bad value "Someone" for 1111111'), "/tests/[id]");
    await flushErrors();
    const rows = await owner`select route, message, total from app_errors`;
    expect(rows.map((r) => ({ ...r }))).toEqual([{ route: "/tests/[id]", message: "Error: Bad value … for …", total: 3 }]);
    expect(await checks.errors!()).toBe(false);
    expect(await checks.app!()).toBe(true);
  });
  it("notices each way that backups can fail", async () => {
    const report = async (last: string | null, archiving: boolean, free: number, checked = "0 minutes") => {
      await owner`delete from backup_status`;
      await owner`insert into backup_status values (1, now() - ${last}::interval, ${archiving}, ${free}, now() - ${checked}::interval)`;
      return (await getBackupHealth()).text;
    };
    await owner`delete from backup_status`;
    expect((await getBackupHealth()).text).toContain("not running");
    expect(await report("1 hour", true, 60, "2 hours")).toContain("not running");
    expect(await report(null, true, 60)).toContain("No backup");
    expect(await report("30 hours", true, 60)).toContain("No backup");
    expect(await report("1 hour", false, 60)).toContain("not reaching");
    expect(await report("1 hour", true, 9)).toContain("9%");
    expect(await checks.backup!()).toBe(false);
    expect(await report("1 hour", true, 60)).toContain("Working");
    expect(await checks.backup!()).toBe(true);
    await expect(withPlatform((tx) => tx.execute(sql`delete from backup_status`))).rejects.toThrow();
  });
});

it("refuses a small Excel file that would fill the memory", async () => {
  const zip = new JSZip();
  zip.file("xl/worksheets/sheet1.xml", Buffer.alloc(60 * 1024 * 1024, 32));
  const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  expect(bytes.length).toBeLessThan(200_000);
  await expect(parseStudentFile(new File([new Uint8Array(bytes)], "x.xlsx"))).rejects.toThrow("too large once opened");
});
