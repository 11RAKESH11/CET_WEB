import { randomUUID } from "node:crypto";
import "../env";
import { platformAdmins, type Paper } from "@/db/schema";
import { drizzle } from "drizzle-orm/postgres-js";
import { sqlClient } from "@/db/connect";
import { addClass, addSection, getStructure, startYear } from "@/features/academics/service";
import { addStaff, addStudents, assignTeacher, listStaff, listStudents } from "@/features/people/service";
import { createTenant } from "@/features/tenants/service";
import type { QuestionInput } from "@/features/questions/input";
import type { Scope } from "@/features/questions/scope";
import { createQuestion, getQuestion, getSyllabus, reviewQuestions, saveImage } from "@/features/questions/service";
import { startAttempt, saveAnswers } from "@/features/tests/attempts";
import { addQuestions, assignTest, createTest, getTest, publishTest, saveSection, saveSettings } from "@/features/tests/service";
import type { Actor, PlatformActor } from "@/lib/auth/actor";
import { hashPassword } from "@/lib/auth/password";
import { loginUser, readSession } from "@/lib/auth/service";

export const owner = sqlClient("cet_owner", { max: 2 });

export async function makePlatformAdmin(password = "platform-pass-1"): Promise<PlatformActor & { loginId: string }> {
  const loginId = `root-${randomUUID().slice(0, 8)}`;
  const [row] = await drizzle(owner).insert(platformAdmins).values({ loginId, name: "Root", passwordHash: await hashPassword(password) }).returning();
  return { adminId: row!.id, name: "Root", loginId };
}

export async function signIn(code: string, loginId: string, password: string) {
  const cookie = await loginUser({ code, loginId, password });
  return { cookie, actor: (await readSession(cookie))!.actor };
}

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export const png = () => new File([Buffer.from(PIXEL, "base64")], "p.png");

export async function sampleQuestion(scope: Scope, changes: Partial<QuestionInput> = {}): Promise<QuestionInput> {
  const physics = (await getSyllabus(scope)).find((s) => s.id === "physics")!;
  const chapter = physics.chapters.find((c) => c.name === "Electric Charges and Fields")!;
  return {
    subjectId: "physics", chapterId: chapter.id, topicId: chapter.topics[0]!.id, difficulty: "easy", type: "single", stem: "The SI unit of charge is",
    options: [{ id: "a", text: "volt" }, { id: "b", text: "coulomb" }], correct: ["b"], numericAnswer: null, tolerance: 0, explanation: "", sourceType: "original", sourceDetail: "", rightsConfirmed: true, ...changes,
  };
}

/** A college with one class, one section, a teacher and a student. */
export async function makeCollege(platform: PlatformActor, planId = "basic") {
  const code = `c-${randomUUID().slice(0, 8)}`;
  const { id, credentials } = await createTenant(platform, { name: `College ${code}`, code, planId, adminName: "Asha Admin", adminLoginId: "admin1" });
  const { actor: admin } = await signIn(code, "admin1", credentials.password);
  await startYear(admin, "2026-27");
  await addClass(admin, "II PU");
  const classId = (await getStructure(admin)).classes[0]!.id;
  await addSection(admin, classId, "A");
  const sectionId = (await getStructure(admin)).sections[0]!.id;
  const teacher = await addStaff(admin, { name: "Tara Teacher", loginId: "t1", role: "teacher" });
  const [student] = await addStudents(admin, [{ name: "Sam Student", loginId: "s1", sectionId }]);
  const teacherId = (await listStaff(admin)).find((s) => s.loginId === "t1")!.id;
  await assignTeacher(admin, { teacherId, sectionId, subjectId: "physics" });
  const studentId = (await listStudents(admin, {})).rows[0]!.id;
  const scope = { area: "college" as const, actor: admin };
  await createQuestion(scope, await sampleQuestion(scope, { stem: `Question of ${code}` }), true);
  await saveImage(scope, png());
  const as = (role: Actor["role"], userId: string): Actor => ({ tenantId: id, userId, role, name: role, loginId: role });
  return { id, code, admin, classId, sectionId, teacherId, studentId, teacherLogin: teacher, studentLogin: student!, teacher: as("teacher", teacherId), student: as("student", studentId) };
}

/** A published test, assigned and open now, with one easy question per type unless given others. */
export async function makeTest(c: Awaited<ReturnType<typeof makeCollege>>, options: { mode?: "practice" | "strict"; accessCode?: string; questions?: Partial<QuestionInput>[]; section?: object } = {}) {
  const scope: Scope = { area: "college", actor: c.teacher };
  const tag = randomUUID().slice(0, 6);
  const list = options.questions ?? [
    { stem: `Single ${tag}`, explanation: `SECRET-${tag}` },
    { stem: `Multiple ${tag}`, type: "multiple", options: ["a", "b", "c", "d"].map((id) => ({ id, text: `Choice ${id}` })), correct: ["a", "b", "c"] },
    { stem: `Number ${tag}`, type: "numerical", options: [], correct: [], numericAnswer: 7.25, tolerance: 0.05 },
  ];
  const ids: string[] = [];
  for (const q of list) {
    const id = await createQuestion(scope, await sampleQuestion(scope, q), true);
    const { question } = (await getQuestion(scope, id))!;
    await reviewQuestions(scope, [{ questionId: id, versionId: question.versionId, revision: question.revision }], "approve");
    ids.push(id);
  }
  const testId = await createTest(c.teacher, { title: `Test ${tag}`, mode: options.mode ?? "strict", templateId: null, subjectId: "physics" });
  await saveSettings(c.teacher, testId, { title: `Test ${tag}`, mode: options.mode ?? "strict", instructions: "", durationMinutes: 30, shuffleQuestions: true, shuffleOptions: true, accessCode: options.accessCode ?? "" });
  const sectionId = (await getTest(c.teacher, testId)).sections[0]!.id;
  await saveSection(c.teacher, testId, sectionId, { name: "Physics", subjectId: "physics", type: null, count: 3, correct: 4, wrong: 1, partial: true, maxAnswers: null, ...options.section });
  await addQuestions(c.teacher, testId, sectionId, ids);
  await publishTest(c.teacher, testId);
  await assignTest(c.teacher, testId, [c.sectionId], new Date(Date.now() - 60_000), new Date(Date.now() + 7_200_000));
  const [paper] = await owner`select paper from published_papers where test_id = ${testId}`;
  return { testId, tag, questionIds: ids, q: (paper!.paper as Paper).sections[0]!.questions.map((q) => q.id) };
}

export async function takeTest(c: Awaited<ReturnType<typeof makeCollege>>) {
  const t = await makeTest(c);
  const started = await startAttempt(c.student, { testId: t.testId, device: "device-one", code: "", takeOver: false });
  if (started.kind !== "started") throw new Error("Could not start");
  await saveAnswers(c.student, started.attemptId, { device: "device-one", answers: [{ q: t.q[0]!, r: ["b"], m: false, s: 1, t: 10 }], events: [] });
  return { ...t, attemptId: started.attemptId };
}
