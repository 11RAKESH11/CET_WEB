import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgCode } from "@/db/errors";
import { withPlatform } from "@/db/platform";
import { classes, enrolments, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { getTaughtSection, removeSection, addSection } from "@/features/academics/service";
import { listStudents, moveStudent, resetPassword, setUserStatus } from "@/features/people/service";
import { readFileSync } from "node:fs";
import { recordConsent, setConsentRequired } from "@/features/people/consent";
import { importPaper } from "@/features/imports/batches";
import { getSyllabus } from "@/features/questions/service";
import { correctKey } from "@/features/tests/results";
import { makeCollege, makePlatformAdmin, owner, takeTest } from "./helpers";

let a: Awaited<ReturnType<typeof makeCollege>>;
let b: typeof a;
let tenantTables: string[];

beforeAll(async () => {
  const platform = await makePlatformAdmin();
  a = await makeCollege(platform);
  b = await makeCollege(platform);
  for (const c of [a, b]) {
    const t = await takeTest(c);
    await correctKey(c.teacher, t.testId, t.q[0]!, { action: "key", correct: ["a"], answer: null, tolerance: 0, reason: "Wrong key" });
    const scope = { area: "college" as const, actor: c.teacher };
    const chapterId = (await getSyllabus(scope))[0]!.chapters[0]!.id;
    await importPaper(scope, new File([new Uint8Array(readFileSync("tests/fixtures/numbered.docx"))], "n.docx"), { subjectId: "physics", chapterId, difficulty: "easy", sourceType: "original", sourceDetail: "" });
    await recordConsent(c.admin, [c.studentId], "2026-06-01");
    await setConsentRequired(c.admin, true);
    await owner`insert into ai_runs (tenant_id, person_id, person_name, questions, cost_usd) values (${c.id}, ${c.teacherId}, 'Tara', 1, 0)`;
  }
  tenantTables = (await owner`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'tenant_id'`).map((r) => r.table_name as string);
}, 40_000); // makes two whole colleges, with everything in them
afterAll(() => owner.end());

const codeOf = (p: Promise<unknown>) => p.then(() => "no error", (e) => pgCode(e) ?? String(e));

describe("every tenant table", () => {
  it("has forced row-level security, and tables without tenant_id are known", async () => {
    const tables = await owner`select relname, relrowsecurity and relforcerowsecurity as protected from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`;
    const shared = ["plans", "subjects", "platform_admins", "platform_sessions", "chapters", "topics", "exams", "exam_chapters", "exam_templates", "app_errors", "backup_status"];
    const unprotected = tables.filter((t) => !t.protected).map((t) => t.relname as string);
    expect(unprotected.sort()).toEqual(shared.sort());
  });

  it("shows a college only its own rows, and nothing without a college", async () => {
    expect(tenantTables.length).toBeGreaterThanOrEqual(27);
    for (const table of tenantTables) {
      const [real] = await owner`select count(*) filter (where tenant_id = ${a.id})::int as a, count(*) filter (where tenant_id = ${b.id})::int as b from ${owner(table)}`;
      expect(real!.a, `${table} needs test rows for both colleges`).toBeGreaterThan(0);
      expect(real!.b, `${table} needs test rows for both colleges`).toBeGreaterThan(0);
      const seen = await withTenant(a.id, (tx) => tx.execute(sql`select distinct tenant_id from ${sql.identifier(table)}`));
      // Rows without a college are the shared bank, which has its own tests.
      expect(seen.map((r) => r.tenant_id).filter(Boolean), table).toEqual([a.id]);
      const none = await withTenant("", (tx) => tx.execute(sql`select 1 from ${sql.identifier(table)}`));
      expect(none.length, table).toBe(0);
    }
  });

  it("cannot be used to move a row into another college", async () => {
    for (const table of tenantTables) {
      expect(await codeOf(withTenant(a.id, (tx) => tx.execute(sql`update ${sql.identifier(table)} set tenant_id = ${b.id}`))), table).toBe("42501");
    }
  });
});

describe("database rules", () => {
  it("rejects a row written for another college", async () => {
    expect(await codeOf(withTenant(a.id, (tx) => tx.insert(users).values({ tenantId: b.id, role: "college_admin", loginId: "evil", name: "Evil", passwordHash: "x" })))).toBe("42501");
  });
  it("rejects a link from one college to another's section", async () => {
    const [c] = await withTenant(a.id, (tx) => tx.select().from(classes));
    expect(await codeOf(withTenant(a.id, (tx) => tx.update(enrolments).set({ sectionId: b.sectionId, yearId: c!.yearId })))).toBe("23503");
  });
  it("does not leak the college into the next query on the same connection", async () => {
    await withTenant(a.id, (tx) => tx.select().from(users));
    expect((await withTenant("", (tx) => tx.select().from(users))).length).toBe(0);
  });
  it("keeps names and logins from the platform role", async () => {
    expect(await codeOf(withPlatform((tx) => tx.execute(sql`select name from users`)))).toBe("42501");
    expect(await codeOf(withPlatform((tx) => tx.execute(sql`select 1 from enrolments`)))).toBe("42501");
  });
  it("keeps platform accounts from the college role", async () => {
    expect(await codeOf(withTenant(a.id, (tx) => tx.execute(sql`select 1 from platform_admins`)))).toBe("42501");
  });
  it("does not allow the audit log to be changed", async () => {
    expect(await codeOf(withTenant(a.id, (tx) => tx.execute(sql`delete from audit_logs`)))).toBe("42501");
  });
});

describe("services given another college's IDs", () => {
  it("find and change nothing", async () => {
    expect((await listStudents(a.admin, { sectionId: b.sectionId })).rows).toEqual([]);
    expect(await getTaughtSection(a.teacher, b.sectionId)).toBeUndefined();
    await expect(resetPassword(a.admin, b.studentId)).rejects.toThrow("no longer exists");
    await expect(setUserStatus(a.admin, b.studentId, "disabled")).rejects.toThrow("no longer exists");
    await expect(moveStudent(a.admin, a.studentId, b.sectionId)).rejects.toThrow("Choose a student");
    await expect(addSection(a.admin, b.classId, "Z")).rejects.toThrow("no longer exists");
    await removeSection(a.admin, b.sectionId);
    const [left] = await owner`select count(*)::int as n from sections where id = ${b.sectionId}`;
    expect(left!.n).toBe(1);
  });
});
