import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listTenantAudit } from "@/features/audit/service";
import { addClass, getStructure, getTaughtSection, getTeaching, getOwnEnrolment, removeClass, startYear } from "@/features/academics/service";
import { checkStudentRows, importStudents, parseStudentFile, studentTemplate } from "@/features/people/import";
import { addStaff, addStudents, listStaff, listStudents, resetPassword, setUserStatus } from "@/features/people/service";
import { listTenants, setTenantPlan, setTenantStatus } from "@/features/tenants/service";
import { ForbiddenError } from "@/lib/errors";
import { changePassword, endSession, loginPlatform, loginUser, readPlatformSession, readSession } from "@/lib/auth/service";
import { checkNewPassword } from "@/lib/auth/password";
import { makeCollege, makePlatformAdmin, owner, signIn } from "./helpers";

let platform: Awaited<ReturnType<typeof makePlatformAdmin>>;
let c: Awaited<ReturnType<typeof makeCollege>>;
beforeAll(async () => {
  platform = await makePlatformAdmin();
  c = await makeCollege(platform);
});
afterAll(() => owner.end());

describe("roles", () => {
  it("keep teachers and students out of admin work", async () => {
    for (const actor of [c.teacher, c.student]) {
      const attempts = [
        () => listStudents(actor, {}), () => listStaff(actor), () => getStructure(actor), () => listTenantAudit(actor),
        () => addStaff(actor, { name: "X Y", loginId: "x1", role: "college_admin" }), () => addStudents(actor, []),
        () => resetPassword(actor, c.studentId), () => setUserStatus(actor, c.studentId, "disabled"), () => addClass(actor, "Z"), () => checkStudentRows(actor, []),
      ];
      for (const attempt of attempts) await expect((async () => attempt())()).rejects.toThrow(ForbiddenError);
    }
  });
  it("limit teachers to sections they teach", async () => {
    expect((await getTeaching(c.teacher)).map((t) => t.subject)).toEqual(["Physics"]);
    expect((await getTaughtSection(c.teacher, c.sectionId))!.students).toHaveLength(1);
    expect(await getTaughtSection({ ...c.teacher, userId: c.studentId }, c.sectionId)).toBeUndefined();
  });
  it("show students their own class", async () => {
    expect(await getOwnEnrolment(c.student)).toEqual({ year: "2026-27", className: "II PU", sectionName: "A" });
  });
});

describe("login", () => {
  it("gives the same message for every wrong detail", async () => {
    const wrong = /details do not match/;
    await expect(loginUser({ code: "nowhere", loginId: "s1", password: "x" })).rejects.toThrow(wrong);
    await expect(loginUser({ code: c.code, loginId: "nobody", password: "x" })).rejects.toThrow(wrong);
    await expect(loginUser({ code: c.code, loginId: "t1", password: "x" })).rejects.toThrow(wrong);
  });
  it("ignores letter case in the code and roll number", async () => {
    expect((await signIn(c.code.toUpperCase(), " S1 ", c.studentLogin.password)).actor.role).toBe("student");
  });
  it("locks an account after 8 wrong passwords, and a reset unlocks it", async () => {
    for (let i = 0; i < 8; i++) await expect(loginUser({ code: c.code, loginId: "s1", password: "bad" })).rejects.toThrow(/do not match/);
    await expect(loginUser({ code: c.code, loginId: "s1", password: c.studentLogin.password })).rejects.toThrow(/Too many/);
    const fresh = await resetPassword(c.admin, c.studentId);
    await signIn(c.code, "s1", fresh.password);
  });
  it("rejects a session token used with another college's ID", async () => {
    const other = await makeCollege(platform);
    const { cookie } = await signIn(c.code, "t1", c.teacherLogin.password);
    expect(await readSession(`${other.id}.${cookie.split(".")[1]}`)).toBeUndefined();
    expect(await readSession("junk")).toBeUndefined();
  });
  it("signs out other devices after a password change", async () => {
    const one = await signIn(c.code, "t1", c.teacherLogin.password);
    const two = await signIn(c.code, "t1", c.teacherLogin.password);
    expect((await readSession(one.cookie))!.mustChangePassword).toBe(true);
    await expect(changePassword(one.actor, one.cookie, "wrong", "longenough9")).rejects.toThrow(/current password/);
    await expect(changePassword(one.actor, one.cookie, c.teacherLogin.password, "short")).rejects.toThrow(/8 characters/);
    await changePassword(one.actor, one.cookie, c.teacherLogin.password, "longenough9");
    expect(() => checkNewPassword("x26C001-pass", "26c001")).toThrow(/roll number/);
    expect(() => checkNewPassword("summer-2012", "12")).not.toThrow();
    expect((await readSession(one.cookie))!.mustChangePassword).toBe(false);
    expect(await readSession(two.cookie)).toBeUndefined();
    await endSession(one.cookie);
    expect(await readSession(one.cookie)).toBeUndefined();
  });
  it("stops at once when an account or college is turned off", async () => {
    const x = await makeCollege(platform);
    const { cookie } = await signIn(x.code, "s1", x.studentLogin.password);
    await setUserStatus(x.admin, x.studentId, "disabled");
    expect(await readSession(cookie)).toBeUndefined();
    await expect(signIn(x.code, "s1", x.studentLogin.password)).rejects.toThrow(/turned off/);
    const teacher = await signIn(x.code, "t1", x.teacherLogin.password);
    await setTenantStatus(platform, x.id, "suspended");
    expect(await readSession(teacher.cookie)).toBeUndefined();
    await expect(signIn(x.code, "t1", x.teacherLogin.password)).rejects.toThrow(/paused/);
    await setTenantStatus(platform, x.id, "active");
    expect(await readSession(teacher.cookie)).toBeDefined();
  });
  it("works for platform admins", async () => {
    await expect(loginPlatform({ loginId: platform.loginId, password: "no" })).rejects.toThrow(/do not match/);
    const token = await loginPlatform({ loginId: platform.loginId, password: "platform-pass-1" });
    expect((await readPlatformSession(token))!.adminId).toBe(platform.adminId);
  });
});

describe("students and limits", () => {
  const people = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ({ name: `Student ${i}`, loginId: `${prefix}${i + 10}`, sectionId: "" }));
  it("holds the plan limit, even for two uploads at once", async () => {
    const x = await makeCollege(platform, "pilot"); // 50 allowed, 1 used
    const batch = (p: string) => addStudents(x.admin, people(30, p).map((s) => ({ ...s, sectionId: x.sectionId })));
    const results = await Promise.allSettled([batch("x"), batch("y")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await listTenants()).find((t) => t.id === x.id)!.students).toBe(31);
  });
  it("blocks a plan smaller than the college", async () => {
    const x = await makeCollege(platform);
    await addStudents(x.admin, people(60, "z").map((s) => ({ ...s, sectionId: x.sectionId })));
    await expect(setTenantPlan(platform, x.id, "pilot")).rejects.toThrow(/61 students/);
    expect((await listStudents(x.admin, { page: 2 })).rows).toHaveLength(11);
    expect((await listStudents(x.admin, { search: "%" })).total).toBe(0);
  });
  it("keeps classes in use and past years", async () => {
    const x = await makeCollege(platform);
    await expect(removeClass(x.admin, x.classId)).rejects.toThrow(/empty/);
    await startYear(x.admin, "2027-28");
    expect((await getStructure(x.admin)).classes).toEqual([]);
    expect(await getOwnEnrolment(x.student)).toBeUndefined();
    await expect(startYear(x.admin, "2026-27")).rejects.toThrow(/already exists/);
    expect((await getStructure(x.admin)).year!.name).toBe("2027-28");
  });
});

describe("Excel upload", () => {
  async function file(rows: unknown[][]) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await studentTemplate()) as unknown as ArrayBuffer);
    rows.forEach((r) => book.worksheets[0]!.addRow(r));
    return new File([await book.xlsx.writeBuffer()], "students.xlsx");
  }
  it("explains each bad row and adds nothing while errors remain", async () => {
    const rows = await parseStudentFile(await file([
      [2601, "Anu  Rao", "ii pu", "a"], ["2602", "", "II PU", "A"], ["2601", "Copy", "II PU", "A"], [],
      ["s1", "Taken", "II PU", "A"], ["2603", "No Section", "II PU", "Q"], ["bad id!", "Bad Id", "II PU", "A"],
    ]));
    const checked = await checkStudentRows(c.admin, rows);
    expect(checked.map((r) => [r.row, r.errors.length])).toEqual([[2, 0], [3, 1], [4, 1], [6, 1], [7, 1], [8, 1]]);
    expect(checked[0]!.student).toMatchObject({ loginId: "2601", name: "Anu Rao" });
    await expect(importStudents(c.admin, rows)).rejects.toThrow(/Row 3/);
    expect((await listStudents(c.admin, {})).total).toBe(1);
  });
  it("adds valid students who can then sign in", async () => {
    const [made] = await importStudents(c.admin, await parseStudentFile(await file([["2601", "Anu Rao", "II PU", "A"]])));
    expect(made!.group).toBe("II PU A");
    expect((await signIn(c.code, "2601", made!.password)).actor.name).toBe("Anu Rao");
  });
  it("rejects other files and layouts", async () => {
    await expect(parseStudentFile(new File(["hello"], "x.xlsx"))).rejects.toThrow(/could not be read/);
    const book = new ExcelJS.Workbook();
    book.addWorksheet("S").addRow(["Name", "Roll"]);
    await expect(parseStudentFile(new File([await book.xlsx.writeBuffer()], "x.xlsx"))).rejects.toThrow(/first row/);
  });
});
