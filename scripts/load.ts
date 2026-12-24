import { fork } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Report, Student } from "./load-students";
import { drizzle } from "drizzle-orm/postgres-js";
import { sqlClient } from "@/db/connect";
import { platformAdmins, type Paper } from "@/db/schema";
import { addClass, addSection, getStructure, startYear } from "@/features/academics/service";
import { addStaff, assignTeacher, listStaff } from "@/features/people/service";
import { createTenant } from "@/features/tenants/service";
import { insertQuestions, getSyllabus, listQuestions, reviewQuestions } from "@/features/questions/service";
import { inBank } from "@/features/questions/scope";
import { addQuestions, assignTest, createTest, getTest, publishTest, saveSection } from "@/features/tests/service";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { loginUser, readSession } from "@/lib/auth/service";

// Pretends to be thousands of students who all take a test at once, then checks that every answer arrived.
// For an empty test server only: npm run load -- https://localhost 5000

const base = new URL(process.argv[2] ?? "https://localhost");
const STUDENTS = Number(process.argv[3] ?? 5000), COLLEGES = 5, QUESTIONS = 60;
const OPEN_SECONDS = Number(process.argv[5] ?? 60), START_SECONDS = 10, WORK_SECONDS = Number(process.argv[4] ?? 60), SUBMIT_SECONDS = 12;

const owner = sqlClient("cet_owner", { max: 4 });
const [busy] = await owner`select count(*)::int as n from tenants where code not like 'load-%'`;
if (busy!.n) throw new Error("This server has real colleges. Run the load test on an empty one.");
const say = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);


const students: Student[] = [];

say("Making colleges and tests");
const passwordHash = await hashPassword(randomUUID());
const [root] = await drizzle(owner).insert(platformAdmins).values({ loginId: `load-${randomUUID().slice(0, 8)}`, name: "Load test", passwordHash }).returning();
const platform = { adminId: root!.id, name: root!.name };
await Promise.all(Array.from({ length: COLLEGES }, async (_, n) => {
  const code = `load-${randomUUID().slice(0, 6)}`;
  const { id: tenantId, credentials } = await createTenant(platform, { name: `Load College ${n + 1}`, code, planId: "enterprise", adminName: "Admin", adminLoginId: "admin" });
  const admin = (await readSession(await loginUser({ code, loginId: "admin", password: credentials.password })))!.actor;
  await startYear(admin, "2026-27");
  await addClass(admin, "II PU");
  await addSection(admin, (await getStructure(admin)).classes[0]!.id, "A");
  const sectionId = (await getStructure(admin)).sections[0]!.id;
  await addStaff(admin, { name: "Teacher", loginId: "t1", role: "teacher" });
  const teacherId = (await listStaff(admin)).find((s) => s.loginId === "t1")!.id;
  await assignTeacher(admin, { teacherId, sectionId, subjectId: "physics" });
  const teacher = { ...admin, userId: teacherId, name: "Teacher", loginId: "t1", role: "teacher" as const };
  const scope = { area: "college" as const, actor: teacher };
  const chapterId = (await getSyllabus(scope))[0]!.chapters[0]!.id;
  await inBank(scope, (bank) => insertQuestions(bank, Array.from({ length: QUESTIONS }, (_, i) => ({
    subjectId: "physics", chapterId, topicId: null, difficulty: "easy" as const, type: "single" as const, stem: `Load question ${i + 1}: a body of mass $${i + 1}$ kg moves at $v = \\frac{${i + 2}}{3}$ m/s. Find its momentum in SI units.`,
    options: ["a", "b", "c", "d"].map((o, k) => ({ id: o, text: `$${(i + 1) * (k + 1)}$ kg m/s` })), correct: ["b"], numericAnswer: null, tolerance: 0, explanation: "", sourceType: "original" as const, sourceDetail: "", rightsConfirmed: true,
  })), true));
  const ids: string[] = [];
  for (let page = 1; ids.length < QUESTIONS; page++) {
    const { rows } = await listQuestions(scope, { bank: "own", page });
    await reviewQuestions(scope, rows.map((r) => ({ questionId: r.id, versionId: r.versionId, revision: r.revision })), "approve");
    ids.push(...rows.map((r) => r.id));
  }
  const testId = await createTest(teacher, { title: "Load test", mode: "strict", templateId: null, subjectId: "physics" });
  const section = (await getTest(teacher, testId)).sections[0]!.id;
  await saveSection(teacher, testId, section, { name: "Physics", subjectId: "physics", type: null, count: QUESTIONS, correct: 4, wrong: 1, partial: false, maxAnswers: null });
  await addQuestions(teacher, testId, section, ids);
  await publishTest(teacher, testId);
  await assignTest(teacher, testId, [sectionId], new Date(Date.now() - 60_000), new Date(Date.now() + 7_200_000));
  const [published] = await owner`select paper from published_papers where test_id = ${testId}`;
  const count = Math.round(STUDENTS / COLLEGES);
  const people = await owner`insert into users (tenant_id, role, login_id, name, password_hash, must_change_password) select ${tenantId}, 'student', 's' || n, 'Student ' || n, ${passwordHash}, false from generate_series(1, ${count}) n returning id`;
  await owner`insert into enrolments (tenant_id, year_id, student_id, section_id) select ${tenantId}, y.id, u.id, ${sectionId} from users u, academic_years y where u.tenant_id = ${tenantId} and u.role = 'student' and y.tenant_id = ${tenantId}`;
  const mine = people.map((p): Student & { hash: string; userId: string } => {
    const token = randomBytes(32).toString("base64url");
    return { userId: p.id as string, cookie: `session=${tenantId}.${token}`, hash: createHash("sha256").update(token).digest("hex"), testId, questions: (published!.paper as Paper).sections[0]!.questions.map((q) => q.id) };
  });
  await owner`insert into sessions ${owner(mine.map((s) => ({ token_hash: s.hash, tenant_id: tenantId, user_id: s.userId, expires_at: new Date(Date.now() + 12 * 3600_000).toISOString() })))}`;
  students.push(...mine.map(({ cookie, testId, questions }) => ({ cookie, testId, questions })));
}));
await owner`analyze`;

// Several processes, so that the pretended students are not slower than the server.
const PROCESSES = 5;
const helpers = Array.from({ length: PROCESSES }, (_, n) => {
  const child = fork(fileURLToPath(new URL("./load-students.ts", import.meta.url)), [base.href]);
  child.on("exit", (code) => { if (code) { console.error("Part of the load test stopped."); process.exit(1); } });
  child.send({ step: "list", students: students.filter((_, i) => i % PROCESSES === n) });
  return child;
});
const everyone = (step: string, seconds: number) => Promise.all(helpers.map((h) => new Promise<Report>((done) => { h.once("message", (m) => done(m as Report)); h.send({ step, seconds }); })));

say(`${students.length} students open their page, then the test page, within ${OPEN_SECONDS} seconds`);
await everyone("open", OPEN_SECONDS);
say(`Everyone presses Start within ${START_SECONDS} seconds`);
await everyone("start", START_SECONDS);
say(`Everyone answers for ${WORK_SECONDS} seconds, a question every 20 seconds`);
await everyone("work", WORK_SECONDS);
say(`Everyone submits within ${SUBMIT_SECONDS} seconds`);
const reports = await everyone("submit", SUBMIT_SECONDS);
helpers.forEach((h) => { h.removeAllListeners("exit"); h.kill(); });
const times: Record<string, number[]> = {}, failed: Record<string, number> = {}, waited: Record<string, number> = {};
for (const r of reports) {
  for (const [k, v] of Object.entries(r.times)) (times[k] ??= []).push(...v);
  for (const [k, v] of Object.entries(r.waited)) waited[k] = (waited[k] ?? 0) + v;
  for (const [k, v] of Object.entries(r.failed)) failed[k] = (failed[k] ?? 0) + v;
}
const firstProblem = reports.map((r) => r.firstProblem).find(Boolean);

say("Checking every answer in the database");
const saved = new Map<string, Map<string, string>>();
for (const a of await owner`select attempt_id, question_id, response from attempt_answers`) saved.set(a.attempt_id, (saved.get(a.attempt_id) ?? new Map()).set(a.question_id, (a.response as string[]).join()));
const marks = new Map((await owner`select id, status, score from attempts`).map((a) => [a.id as string, a]));
let sent = 0, lost = 0, wrongMarks = 0;
for (const s of reports.flatMap((r) => r.sent)) {
  const answers = new Map(s.answers);
  const have = saved.get(s.attempt) ?? new Map();
  for (const [q, r] of answers) { sent++; if (have.get(q) !== r) lost++; }
  const right = [...answers.values()].filter((r) => r === "b").length;
  const m = marks.get(s.attempt);
  if (m?.status !== "submitted" || m.score !== right * 4 - (answers.size - right)) wrongMarks++;
}

const row = (kind: string, list: number[]) => { list.sort((a, b) => a - b); const at = (p: number) => `${Math.round(list[Math.floor((list.length - 1) * p)]!)} ms`; return { requests: list.length, failed: failed[kind] ?? 0, "told to wait": waited[kind] ?? 0, half: at(0.5), "95 in 100": at(0.95), "99 in 100": at(0.99), slowest: at(1) }; };
console.table(Object.fromEntries(Object.entries(times).map(([k, v]) => [k, row(k, v)])));
if (firstProblem) console.log("First problem:", firstProblem);
const began = performance.now();
await Promise.all(Array.from({ length: 100 }, () => verifyPassword(passwordHash, "x")));
console.log(`Password checks on this computer: ${Math.round(100_000 / (performance.now() - began))} a second for each copy of the app`);
console.log(`Answers sent ${sent}, lost ${lost}. Students with a missing or wrong mark: ${wrongMarks}.`);
process.exit(lost || wrongMarks ? 1 : 0);
