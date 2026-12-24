import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgCode } from "@/db/errors";
import { attemptAnswers, attempts, publishedPapers, type KeySection, type Paper, type SavedAnswer } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { getQuestion, getSyllabus, updateQuestion } from "@/features/questions/service";
import { getStudentTest, listStudentTests, saveAnswers, startAttempt } from "@/features/tests/attempts";
import { markPaper } from "@/features/tests/marking";
import { arrange } from "@/features/tests/order";
import { acceptLate, addQuestions, assignTest, autoPick, changeTimes, createTest, deleteTest, getTest, listTemplates, listTests, publishTest, releaseResults, unassignTest } from "@/features/tests/service";
import { getMarks } from "@/features/tests/results";
import { inputTime, readTime } from "@/features/tests/time";
import { ForbiddenError } from "@/lib/errors";
import { makeCollege, makePlatformAdmin, makeTest, owner, sampleQuestion, takeTest } from "./helpers";

let c: Awaited<ReturnType<typeof makeCollege>>;
let other: typeof c;
beforeAll(async () => {
  const root = await makePlatformAdmin();
  c = await makeCollege(root);
  other = await makeCollege(root);
});
afterAll(() => owner.end());

const A = "device-one", B = "device-two";
const start = async (testId: string, device = A, more = {}) => {
  const s = await startAttempt(c.student, { testId, device, code: "", takeOver: false, ...more });
  if (s.kind !== "started") throw new Error(s.kind);
  return s;
};
const ans = (q: string, r: string[], s = 1): SavedAnswer => ({ q, r, m: false, s, t: 100 });
const save = (id: string, answers: SavedAnswer[], device = A, submit = false) => saveAnswers(c.student, id, { device, answers, events: [] }, submit);
const stored = async (id: string) => Object.fromEntries((await owner`select question_id, response from attempt_answers where attempt_id = ${id}`).map((r) => [r.question_id, r.response]));
/** Moves an attempt's deadline into the past, as if time had gone by. */
const pass = (id: string, seconds: number) => owner`update attempts set deadline_at = now() - make_interval(secs => ${seconds}) where id = ${id}`;
const row = async (testId: string) => (await getMarks(c.teacher, testId)).rows[0]!;

describe("marking", () => {
  const about = { subject: "physics", chapter: "Atoms", explanation: "" };
  const section = (more: Partial<KeySection> = {}): KeySection => ({
    id: "s", correct: 4, wrong: 1, partial: true, maxAnswers: null,
    questions: [{ ...about, id: "one", type: "single", correct: ["b"], answer: null, tolerance: 0 }, { ...about, id: "many", type: "multiple", correct: ["a", "b", "c"], answer: null, tolerance: 0 }, { ...about, id: "num", type: "numerical", correct: [], answer: 0.3, tolerance: 0 }], ...more,
  });
  const mark = (answers: Record<string, string[]>, more = {}) => markPaper([section(more)], new Map(Object.entries(answers)));
  it("follows the section's marks", () => {
    expect(mark({ one: ["b"], many: ["c", "a", "b"], num: ["0.30"] })).toMatchObject({ score: 12, maxScore: 12 });
    expect(mark({ one: ["a"], num: ["0.31"] }).score).toBe(-2);
    expect(mark({}).score).toBe(0);
    expect(mark({ one: [], num: [""] }).marked.num!.status).toBe("blank");
  });
  it("gives part marks only when every chosen option is right", () => {
    expect(mark({ many: ["a", "b"] }).marked.many).toEqual({ status: "partial", marks: 2 });
    expect(mark({ many: ["a", "d"] }).marked.many).toEqual({ status: "wrong", marks: -1 });
    expect(mark({ many: ["a", "b"] }, { partial: false }).marked.many!.status).toBe("wrong");
  });
  it("accepts numbers inside the tolerance, despite decimal rounding", () => {
    const num = (given: string, answer: number, tolerance: number) => markPaper([section({ questions: [{ ...about, id: "n", type: "numerical", correct: [], answer, tolerance }] })], new Map([["n", [given]]])).marked.n!.status;
    expect(num("0.3", 0.1 + 0.2, 0)).toBe("correct");
    expect(num("1.1", 1, 0.1)).toBe("correct");
    expect(num("1.11", 1, 0.1)).toBe("wrong");
    expect(num("-5", 5, 0)).toBe("wrong");
    expect(num("0", 0, 0)).toBe("correct");
  });
  it("counts only the allowed number of answers", () => {
    expect(mark({ one: ["b"], many: ["a", "b", "c"], num: ["9"] }, { maxAnswers: 2 })).toMatchObject({ score: 8, maxScore: 8 });
  });
});

describe("question order", () => {
  const q = (id: string, texts = ["w", "x", "y", "z"]) => ({ id, type: "single" as const, stem: id, options: texts.map((text, i) => ({ id: "abcd"[i]!, text })) });
  const paper = (questions: ReturnType<typeof q>[]): Paper => ({ title: "", instructions: "", durationMinutes: 1, mode: "strict", shuffleQuestions: true, shuffleOptions: true, sections: [{ id: "s", name: "", correct: 1, wrong: 0, partial: false, maxAnswers: null, questions }] });
  it("is stable for one student and differs between students", () => {
    const p = paper(Array.from({ length: 20 }, (_, i) => q(`q${i}`)));
    expect(arrange(p, 5)).toEqual(arrange(p, 5));
    expect(arrange(p, 5)).not.toEqual(arrange(p, 6));
    expect(arrange(p, 5)[0]!.questions.map((x) => x.id).sort()).toEqual(p.sections[0]!.questions.map((x) => x.id).sort());
  });
  it("does not move options that refer to other options", () => {
    for (const last of ["All of the above", "None of these", "Both A and B", "both (a) and (b)", "None of the above"]) {
      const p = paper([q("q", ["1", "2", "3", last])]);
      for (let seed = 0; seed < 10; seed++) expect(arrange(p, seed)[0]!.questions[0]!.options.at(-1)!.text, last).toBe(last);
    }
  });
});

describe("building and publishing", () => {
  it("freezes the paper and leaves every answer out of it", async () => {
    const t = await makeTest(c);
    const [saved] = await owner`select paper::text as paper from published_papers where test_id = ${t.testId}`;
    expect(saved!.paper).not.toMatch(/correct"\s*:\s*\[|SECRET|numericAnswer|tolerance|explanation/);
    const started = await start(t.testId);
    expect(JSON.stringify(started)).not.toMatch(/correct\\*"\s*:\s*\[|SECRET|numericAnswer|tolerance|explanation|7\.25/);
    // A later edit to the question does not reach the published test.
    const scope = { area: "college" as const, actor: c.teacher };
    const { question } = (await getQuestion(scope, t.questionIds[0]!))!;
    await updateQuestion(scope, t.questionIds[0]!, question, await sampleQuestion(scope, { stem: "Changed" }), true);
    expect((await getTest(c.teacher, t.testId)).questions[0]!.question!.stem).toBe(`Single ${t.tag}`);
  });
  it("cannot change after publishing, even by direct database access", async () => {
    const t = await makeTest(c);
    const s = (await getTest(c.teacher, t.testId)).sections[0]!.id;
    await expect(addQuestions(c.teacher, t.testId, s, t.questionIds)).rejects.toThrow(/published/);
    await expect(publishTest(c.teacher, t.testId)).rejects.toThrow(/published/);
    const forced = withTenant(c.id, (tx) => tx.update(publishedPapers).set({ paper: {} as Paper }).where(eq(publishedPapers.testId, t.testId)));
    expect(await forced.then(() => "no error", pgCode)).toBe("42501");
  });
  it("refuses an empty section, unapproved questions and the wrong subject", async () => {
    const id = await createTest(c.teacher, { title: "Empty", mode: "strict", templateId: null, subjectId: "physics" });
    await expect(publishTest(c.teacher, id)).rejects.toThrow(/Add questions/);
    const [draft] = await owner`select id from questions where tenant_id = ${c.id} and live_version_id is null limit 1`;
    const s = (await getTest(c.teacher, id)).sections[0]!.id;
    await expect(addQuestions(c.teacher, id, s, [draft!.id])).rejects.toThrow(/no longer be used/);
  });
  it("picks at random by chapter and level, without repeats, and says what is short", async () => {
    await makeTest(c);
    const id = await createTest(c.teacher, { title: "Auto", mode: "practice", templateId: null, subjectId: "physics" });
    const s = (await getTest(c.teacher, id)).sections[0]!.id;
    const chapter = (await getSyllabus({ area: "college", actor: c.teacher }))[0]!.chapters.find((x) => x.name === "Electric Charges and Fields")!;
    expect(await autoPick(c.teacher, id, s, { chapterIds: [chapter.id], easy: 2, medium: 0, hard: 1 })).toEqual({ added: 2, short: "Not enough approved questions: 1 hard short." });
    await autoPick(c.teacher, id, s, { chapterIds: [chapter.id], easy: 1, medium: 0, hard: 0 });
    const used = (await getTest(c.teacher, id)).questions.map((x) => x.question!.id);
    expect(new Set(used).size).toBe(3);
  });
  it("copies an exam pattern", async () => {
    const neet = (await listTemplates(c.teacher)).find((t) => t.name === "NEET")!;
    const id = await createTest(c.admin, { title: "Mock", mode: "strict", templateId: neet.id, subjectId: null });
    const { sections, test } = await getTest(c.admin, id);
    expect([test.durationMinutes, sections.reduce((n, x) => n + x.targetCount * x.correct, 0)]).toEqual([180, 720]);
  });
});

describe("who can do what", () => {
  it("keeps students out of tests and staff out of attempts", async () => {
    const t = await makeTest(c);
    for (const run of [() => listTests(c.student), () => getTest(c.student, t.testId), () => getMarks(c.student, t.testId), () => releaseResults(c.student, t.testId), () => listStudentTests(c.teacher), () => startAttempt(c.teacher, { testId: t.testId, device: A, code: "", takeOver: false })]) await expect((async () => run())()).rejects.toThrow(ForbiddenError);
  });
  it("hides one college's tests and attempts from another", async () => {
    const t = await takeTest(c);
    await expect(getTest(other.admin, t.testId)).rejects.toThrow(/no longer exists/);
    await expect(assignTest(other.admin, t.testId, [other.sectionId], new Date(), new Date(Date.now() + 1e6))).rejects.toThrow(/no longer exists/);
    await expect(startAttempt(other.student, { testId: t.testId, device: A, code: "", takeOver: false })).rejects.toThrow(/no longer exists/);
    expect(await saveAnswers(other.student, t.attemptId, { device: A, answers: [], events: [] }, true)).toBeUndefined();
  });
  it("limits teachers to their own tests and sections", async () => {
    const id = await createTest(c.admin, { title: "Admin test", mode: "strict", templateId: null, subjectId: null });
    await expect(getTest(c.teacher, id)).rejects.toThrow(/no longer exists/);
    const t = await makeTest(c);
    await expect(assignTest(c.teacher, t.testId, [other.sectionId], new Date(), new Date(Date.now() + 1e6))).rejects.toThrow(/from the list/);
  });
  it("does not let exam code reach the answers", () => {
    const code = readFileSync("src/features/tests/attempts.ts", "utf8").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/paperKeys|answerKeys|paper_keys|answer_keys|questionVersions/);
  });
});

describe("taking a test", () => {
  it("opens only in its window, once, with the right code", async () => {
    const t = await makeTest(c, { accessCode: "Lab42" });
    await expect(start(t.testId)).rejects.toThrow(/access code/);
    const assignment = (await getTest(c.teacher, t.testId)).assignments[0]!;
    await changeTimes(c.teacher, t.testId, assignment.id, new Date(Date.now() + 1e6), new Date(Date.now() + 2e6));
    await expect(start(t.testId, A, { code: "lab42" })).rejects.toThrow(/not opened/);
    await changeTimes(c.teacher, t.testId, assignment.id, new Date(Date.now() - 1e6), new Date(Date.now() + 2e6));
    const s = await start(t.testId, A, { code: " lab42 " });
    await save(s.attemptId, [], A, true);
    await expect(start(t.testId, A, { code: "lab42" })).rejects.toThrow(/already taken/);
  });
  it("ends at the closing time when that comes before the full duration", async () => {
    const t = await makeTest(c);
    const assignment = (await getTest(c.teacher, t.testId)).assignments[0]!;
    const closes = new Date(Date.now() + 600_000);
    await changeTimes(c.teacher, t.testId, assignment.id, new Date(Date.now() - 1000), closes);
    const s = await start(t.testId);
    expect(s.deadline).toBe(closes.getTime());
    // More time given while the student is writing.
    await changeTimes(c.teacher, t.testId, assignment.id, new Date(Date.now() - 1000), new Date(Date.now() + 9e6));
    const saved = await save(s.attemptId, []);
    expect(saved).toMatchObject({ kind: "saved" });
    expect((saved as { deadline: number }).deadline - s.now).toBeGreaterThan(29 * 60_000);
  });
  it("keeps the newest answer when saves repeat or arrive out of order", async () => {
    const t = await makeTest(c);
    const { attemptId } = await start(t.testId);
    await Promise.all([save(attemptId, [ans(t.q[0]!, ["a"], 5)]), save(attemptId, [ans(t.q[0]!, ["b"], 9)]), save(attemptId, [ans(t.q[0]!, ["a"], 2)]), save(attemptId, [ans(t.q[0]!, ["b"], 9)])]);
    expect((await stored(attemptId))[t.q[0]!]).toEqual(["b"]);
    await save(attemptId, [ans(t.q[0]!, [], 10)]);
    expect((await stored(attemptId))[t.q[0]!]).toEqual([]);
  });
  it("gives the same attempt and saved answers after the browser closes", async () => {
    const t = await makeTest(c);
    const first = await start(t.testId);
    await save(first.attemptId, [ans(t.q[2]!, ["7.2"], 3)]);
    const again = await start(t.testId);
    expect(again).toMatchObject({ attemptId: first.attemptId, seed: first.seed, deadline: first.deadline, answers: [{ q: t.q[2], r: ["7.2"], s: 3 }] });
  });
  it("makes one attempt when Start is pressed many times at once", async () => {
    const t = await makeTest(c, { mode: "practice" });
    const all = await Promise.all(Array.from({ length: 6 }, () => start(t.testId)));
    expect(new Set(all.map((s) => s.attemptId)).size).toBe(1);
  });
  it("moves to a new device, stops the old one, and keeps its unsent answers for the teacher", async () => {
    const t = await makeTest(c);
    const { attemptId } = await start(t.testId);
    await save(attemptId, [ans(t.q[0]!, ["b"])]);
    expect(await startAttempt(c.student, { testId: t.testId, device: B, code: "", takeOver: false })).toEqual({ kind: "other_device" });
    expect((await start(t.testId, B, { takeOver: true })).answers).toHaveLength(1);
    expect(await save(attemptId, [ans(t.q[2]!, ["7.25"], 2)])).toEqual({ kind: "moved" });
    expect((await stored(attemptId))[t.q[2]!]).toBeUndefined();
    await save(attemptId, [], B, true);
    expect(await row(t.testId)).toMatchObject({ best: { score: 4, switched: 1 }, late: [attemptId] });
    // The old phone also held a different first answer. Accepting must not replace the final one.
    await save(attemptId, [ans(t.q[0]!, ["a"], 50)]);
    await acceptLate(c.teacher, t.testId, attemptId);
    expect(await stored(attemptId)).toEqual({ [t.q[0]!]: ["b"], [t.q[2]!]: ["7.25"] });
    expect(await row(t.testId)).toMatchObject({ best: { score: 8 }, late: [] });
  });
  it("rejects answers from another test and options that do not exist", async () => {
    const [t, u] = [await makeTest(c), await makeTest(c)];
    const { attemptId } = await start(t.testId);
    await expect(save(attemptId, [ans(u.q[0]!, ["a"])])).rejects.toThrow(/do not belong/);
    await expect(save(attemptId, [ans(t.q[0]!, ["zz"])])).rejects.toThrow(/do not belong/);
  });
});

describe("finishing", () => {
  it("marks on submit and shows a strict result only after release", async () => {
    const t = await makeTest(c);
    const { attemptId } = await start(t.testId);
    expect(await save(attemptId, [ans(t.q[0]!, ["b"]), ans(t.q[1]!, ["a", "b"]), ans(t.q[2]!, ["9"])], A, true)).toEqual({ kind: "finished", late: 0, result: undefined });
    expect(await getStudentTest(c.student, t.testId)).toMatchObject({ state: "done", waitingForResult: true, result: undefined });
    expect((await row(t.testId)).best).toMatchObject({ score: 5, maxScore: 12 });
    await releaseResults(c.teacher, t.testId);
    expect((await getStudentTest(c.student, t.testId))!.result).toEqual({ score: 5, maxScore: 12 });
  });
  it("accepts a save within the grace period and holds a later one for the teacher", async () => {
    const t = await makeTest(c);
    const { attemptId } = await start(t.testId);
    await pass(attemptId, 10);
    expect(await save(attemptId, [ans(t.q[0]!, ["b"])])).toMatchObject({ kind: "saved" });
    await pass(attemptId, 60);
    // The first answer comes again with only more time on it. That is not a late answer.
    const late = [ans(t.q[2]!, ["7.25"], 2), ans(t.q[0]!, ["b"], 7)];
    expect(await save(attemptId, late)).toMatchObject({ kind: "finished", late: 1 });
    expect(await save(attemptId, late)).toMatchObject({ kind: "finished", late: 0 }); // a resend is not counted twice
    expect(await row(t.testId)).toMatchObject({ best: { score: 4, endedBy: "time" }, late: [attemptId] });
    await acceptLate(c.teacher, t.testId, attemptId);
    expect(await row(t.testId)).toMatchObject({ best: { score: 8 }, late: [] });
    // Answers that arrive after that are flagged again.
    await save(attemptId, [ans(t.q[1]!, ["a", "b", "c"], 3)]);
    expect((await row(t.testId)).late).toEqual([attemptId]);
  });
  it("submits for a student whose device stayed off", async () => {
    const t = await makeTest(c);
    const { attemptId } = await start(t.testId);
    await save(attemptId, [ans(t.q[0]!, ["b"])]);
    await pass(attemptId, 3600);
    expect(await row(t.testId)).toMatchObject({ open: false, best: { score: 4, endedBy: "time" } });
  });
  it("allows repeat practice and keeps the best score", async () => {
    const t = await makeTest(c, { mode: "practice" });
    const one = await start(t.testId);
    expect(await save(one.attemptId, [ans(t.q[0]!, ["b"])], A, true)).toMatchObject({ result: { score: 4 } });
    const two = await start(t.testId);
    expect(two.attemptId).not.toBe(one.attemptId);
    await save(two.attemptId, [ans(t.q[0]!, ["a"])], A, true);
    expect(await row(t.testId)).toMatchObject({ attempts: 2, best: { score: 4 } });
  });
  it("loses nothing when a save and the submit arrive together", async () => {
    // Whichever arrives first. The exam page sends everything the server has not confirmed yet, so each submit holds both answers.
    for (let n = 0; n < 6; n++) {
      const t = await makeTest(c);
      const { attemptId } = await start(t.testId);
      const all = [ans(t.q[0]!, ["b"], 1), ans(t.q[2]!, ["7.25"], 2)];
      const calls = [() => save(attemptId, all.slice(0, 1)), () => save(attemptId, all, A, true), () => save(attemptId, all, A, true)];
      await Promise.all([...calls.slice(n % 3), ...calls.slice(0, n % 3)].map((call) => call()));
      expect(await row(t.testId)).toMatchObject({ best: { score: 8 }, late: [] });
    }
  });
  it("keeps a test, its section and its attempts once a student has started", async () => {
    const t = await takeTest(c);
    await expect(deleteTest(c.teacher, t.testId)).rejects.toThrow(/already taken/);
    const a = (await getTest(c.teacher, t.testId)).assignments[0]!;
    await expect(unassignTest(c.teacher, t.testId, a.id)).rejects.toThrow(/already started/);
    const erase = withTenant(c.id, (tx) => tx.delete(attempts).where(eq(attempts.id, t.attemptId)));
    expect(await erase.then(() => "no error", pgCode)).toBe("42501");
    const wipe = withTenant(c.id, (tx) => tx.delete(attemptAnswers).where(eq(attemptAnswers.attemptId, t.attemptId)));
    expect(await wipe.then(() => "no error", pgCode)).toBe("42501");
  });
});

describe("times", () => {
  it("are read and shown in Indian time", () => {
    const d = readTime("2026-12-24T09:30")!;
    expect(d.toISOString()).toBe("2026-12-24T04:00:00.000Z");
    expect(inputTime(d)).toBe("2026-12-24T09:30");
    expect(readTime("tomorrow")).toBeUndefined();
  });
});
