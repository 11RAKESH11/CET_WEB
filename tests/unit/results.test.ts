import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addStudents, assignTeacher, listStudents, addStaff, listStaff } from "@/features/people/service";
import { getStudentTest, saveAnswers, startAttempt } from "@/features/tests/attempts";
import { marksWorkbook } from "@/features/tests/export";
import { correctKey, getCollegeReport, getLive, getMarks, getOwnResult, getProgress, getReport, giveExtraTime } from "@/features/tests/results";
import { changeTimes, createTest, getTest, listTests, releaseResults } from "@/features/tests/service";
import type { Actor } from "@/lib/auth/actor";
import { ForbiddenError } from "@/lib/errors";
import { makeCollege, makePlatformAdmin, makeTest, owner } from "./helpers";

let c: Awaited<ReturnType<typeof makeCollege>>;
let other: typeof c;
const people: Record<string, Actor> = {};
beforeAll(async () => {
  const root = await makePlatformAdmin();
  c = await makeCollege(root, "pro");
  other = await makeCollege(root);
  // With the student makeCollege adds, that is five: Ann, Bob, Cat, Dan, and Sam who never takes a test.
  await addStudents(c.admin, ["Ann", "Bob", "Cat", "Dan"].map((name) => ({ name, loginId: name.toLowerCase(), sectionId: c.sectionId })));
  for (const s of (await listStudents(c.admin, {})).rows) people[s.name] = { tenantId: c.id, userId: s.id, name: s.name, loginId: s.loginId, role: "student" };
});
afterAll(() => owner.end());

const D = "device-one";
async function sit(name: string, testId: string, q: string[], answers: (string[] | null)[], submit = true) {
  const s = await startAttempt(people[name]!, { testId, device: D, code: "", takeOver: false });
  if (s.kind !== "started") throw new Error(s.kind);
  await saveAnswers(people[name]!, s.attemptId, { device: D, events: [], answers: answers.flatMap((r, i) => (r ? [{ q: q[i]!, r, m: false, s: i + 1, t: 10_000 * (i + 1) }] : [])) }, submit);
  return s.attemptId;
}
const scores = async (testId: string) => Object.fromEntries((await getMarks(c.teacher, testId)).rows.flatMap((r) => (r.best ? [[r.name, [r.best.score, r.rank]]] : [])));

/*
 * Worked by hand. +4 correct, -1 wrong, part marks 1 per right option.
 *   Question    Single (key B)   Multiple (key A B C)   Number (7.25 ± 0.05)   Total  Rank
 *   Ann         B      +4        A B C        +4        7.25       +4           12     1
 *   Bob         B      +4        A B          +2        9          -1            5     2
 *   Cat         A      -1        blank         0        7.3        +4            3     3
 *   Dan         B      +4        A D          -1        blank       0            3     3
 *   Average 23 / 4 = 5.75. Median (3 + 5) / 2 = 4. Highest 12, lowest 3, one absent.
 */
async function sample() {
  const t = await makeTest(c);
  await sit("Ann", t.testId, t.q, [["b"], ["a", "b", "c"], ["7.25"]]);
  await sit("Bob", t.testId, t.q, [["b"], ["a", "b"], ["9"]]);
  await sit("Cat", t.testId, t.q, [["a"], null, ["7.3"]]);
  await sit("Dan", t.testId, t.q, [["b"], ["a", "d"], null]);
  return t;
}

describe("a sample worked by hand", () => {
  let t: Awaited<ReturnType<typeof sample>>;
  beforeAll(async () => { t = await sample(); });

  it("matches scores, ranks and the summary", async () => {
    expect(await scores(t.testId)).toEqual({ Ann: [12, 1], Bob: [5, 2], Cat: [3, 3], Dan: [3, 3] });
    const { summary, absent, questions, chapters } = await getReport(c.teacher, t.testId);
    expect({ ...summary }).toEqual({ n: 4, average: 5.75, highest: 12, lowest: 3, median: 4, most: 12 });
    expect(absent).toBe(1);
    expect(questions.map(({ right, partial, wrong, blank, topWrong }) => [right, partial, wrong, blank, topWrong?.answer])).toEqual([[3, 0, 1, 0, "A"], [1, 1, 1, 1, expect.stringMatching(/^A, [BD]$/)], [2, 0, 1, 1, "9"]]);
    expect(questions[0]!.seconds).toBe(10);
    expect(chapters).toEqual([{ subject: "physics", chapter: "Electric Charges and Fields", right: 6, wrong: 4, blank: 2 }]);
  });
  it("exports the same marks to Excel", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await marksWorkbook(await getMarks(c.teacher, t.testId))) as never);
    const rows = book.worksheets[0]!.getSheetValues().slice(1).map((r) => (r as unknown[]).slice(1));
    expect(rows[0]).toEqual(["Rank", "Roll number", "Name", "Section", "Marks", "Out of", "Percentage", "Status"]);
    expect(rows[1]).toEqual([1, "ann", "Ann", "II PU A", 12, 12, 100, "Submitted"]);
    expect(rows[2]).toEqual([2, "bob", "Bob", "II PU A", 5, 12, 41.67, "Submitted"]);
    expect((rows[5] as unknown[]).at(-1)).toBe("Absent");
  });
  it("marks everyone again after each kind of correction", async () => {
    const fix = (q: number, action: "key" | "everyone" | "cancel", more = {}) => correctKey(c.teacher, t.testId, t.q[q]!, { action, correct: [], answer: null, tolerance: 0, reason: "Checked again", ...more });
    // Key becomes A. Ann -1+4+4, Bob -1+2-1, Cat 4+0+4, Dan -1-1+0.
    expect(await fix(0, "key", { correct: ["a"] })).toBe(4);
    expect(await scores(t.testId)).toEqual({ Ann: [7, 2], Bob: [0, 3], Cat: [8, 1], Dan: [-2, 4] });
    // Both A and B accepted: everybody has +4 on the first question.
    await fix(0, "key", { correct: ["a", "b"] });
    expect(await scores(t.testId)).toEqual({ Ann: [12, 1], Bob: [5, 3], Cat: [8, 2], Dan: [3, 4] });
    // Full marks to all on the number: Bob 4+2+4, Dan 4-1+4.
    await fix(2, "everyone");
    expect(await scores(t.testId)).toEqual({ Ann: [12, 1], Bob: [10, 2], Cat: [8, 3], Dan: [7, 4] });
    // The second question is taken out, so the total is 8 and all four have 4+4.
    await fix(1, "cancel");
    expect(await scores(t.testId)).toEqual({ Ann: [8, 1], Bob: [8, 1], Cat: [8, 1], Dan: [8, 1] });
    const report = await getReport(c.teacher, t.testId);
    expect(report.summary.most).toBe(8);
    expect(report.changes.map((x) => [x.action, x.personName, x.reason])).toEqual([["cancel", "teacher", "Checked again"], ["everyone", "teacher", "Checked again"], ["key", "teacher", "Checked again"], ["key", "teacher", "Checked again"]]);
  });
  it("rejects a correction that makes no sense", async () => {
    const bad = (q: string, more = {}) => correctKey(c.teacher, t.testId, q, { action: "key", correct: [], answer: null, tolerance: 0, reason: "x y z", ...more });
    await expect(bad(t.q[0]!)).rejects.toThrow(/Tick/);
    await expect(bad(t.q[0]!, { correct: ["z"] })).rejects.toThrow(/Tick/);
    await expect(bad(t.q[2]!)).rejects.toThrow(/number/);
    await expect(bad(t.testId, { correct: ["a"] })).rejects.toThrow(/not in the test/);
  });
});

describe("marks given to everyone", () => {
  it("cannot lift an “answer any 2” section above its total", async () => {
    const t = await makeTest(c, { section: { maxAnswers: 2 } });
    await sit("Ann", t.testId, t.q, [["b"], ["a", "b", "c"], null]);
    await correctKey(c.teacher, t.testId, t.q[2]!, { action: "everyone", correct: [], answer: null, tolerance: 0, reason: "Misprint" });
    expect((await getMarks(c.teacher, t.testId)).rows.find((r) => r.name === "Ann")!.best).toMatchObject({ score: 8, maxScore: 8 });
  });
  it("reaches students who finish while the correction is running", async () => {
    const t = await makeTest(c);
    const names = ["Ann", "Bob", "Cat", "Dan"];
    const ids: string[] = [];
    for (const n of names) ids.push(await sit(n, t.testId, t.q, [["a"]], false));
    await Promise.all([...names.map((n, i) => saveAnswers(people[n]!, ids[i]!, { device: D, answers: [], events: [] }, true)), correctKey(c.teacher, t.testId, t.q[0]!, { action: "key", correct: ["a"], answer: null, tolerance: 0, reason: "Wrong key" })]);
    expect(Object.values(await scores(t.testId))).toEqual([[4, 1], [4, 1], [4, 1], [4, 1]]);
  });
});

describe("what a student can see", () => {
  it("is nothing before release, then answers, explanations and rank", async () => {
    const t = await sample();
    expect(await getOwnResult(people.Bob!, t.testId)).toBeUndefined();
    expect((await getProgress(people.Bob!)).tests.some((x) => x.testId === t.testId)).toBe(false);
    await releaseResults(c.teacher, t.testId);
    const r = (await getOwnResult(people.Bob!, t.testId))!;
    expect([r.score, r.maxScore, r.place]).toMatchObject([5, 12, { rank: 2, of: 4 }]);
    const single = r.questions.find((x) => x.q.id === t.q[0])!;
    expect(single).toMatchObject({ response: ["b"], key: { correct: ["b"], explanation: `SECRET-${t.tag}` }, marked: { status: "correct", marks: 4 }, seconds: 10 });
    expect((await getProgress(people.Bob!)).tests.at(-1)).toMatchObject({ testId: t.testId, score: 5 });
  });
  it("is only their own", async () => {
    const t = await makeTest(c, { mode: "practice" });
    await sit("Ann", t.testId, t.q, [["b"], null, null]);
    expect(await getOwnResult(people.Bob!, t.testId)).toBeUndefined();
    expect(await getOwnResult(other.student, t.testId)).toBeUndefined();
    await sit("Ann", t.testId, t.q, [["a"], null, null]);
    expect((await getOwnResult(people.Ann!, t.testId))!.score).toBe(-1);
    expect(await getOwnResult(people.Ann!, t.testId, 1)).toMatchObject({ score: 4, attempts: [{ number: 1, score: 4 }, { number: 2, score: -1 }], place: undefined });
    expect((await scores(t.testId)).Ann).toEqual([4, 1]);
  });
});

describe("extra time", () => {
  it("reaches one student, a section, and survives a change of times", async () => {
    const t = await makeTest(c);
    const [ann] = [await sit("Ann", t.testId, t.q, [["b"]], false), await sit("Bob", t.testId, t.q, [["b"]], false)];
    const ends = async () => Object.fromEntries((await getLive(c.teacher, t.testId)).rows.flatMap((r) => (r.attempt ? [[r.name, r.attempt.deadlineAt.getTime()]] : [])));
    const before = await ends();
    await giveExtraTime(c.teacher, t.testId, { attemptId: ann }, 10);
    expect(await giveExtraTime(c.teacher, t.testId, { sectionId: c.sectionId }, 5)).toEqual({ students: 2, reopened: 0 });
    const after = await ends();
    expect([after.Ann! - before.Ann!, after.Bob! - before.Bob!]).toEqual([15 * 60_000, 5 * 60_000]);
    const a = (await getTest(c.teacher, t.testId)).assignments[0]!;
    await changeTimes(c.teacher, t.testId, a.id, a.opensAt, new Date(Date.now() + 9e6));
    expect(await ends()).toEqual(after);
  });
  it("reopens a finished test with its answers, but not after release", async () => {
    const t = await makeTest(c);
    const id = await sit("Ann", t.testId, t.q, [["b"], null, null]);
    await owner`update attempts set deadline_at = now() - interval '10 minutes' where id = ${id}`;
    expect(await giveExtraTime(c.teacher, t.testId, { attemptId: id }, 15)).toEqual({ students: 1, reopened: 1 });
    expect((await getStudentTest(people.Ann!, t.testId))!.state).toBe("in_progress");
    const again = await startAttempt(people.Ann!, { testId: t.testId, device: D, code: "", takeOver: false });
    expect(again).toMatchObject({ attemptId: id, answers: [{ q: t.q[0], r: ["b"] }] });
    if (again.kind === "started") expect(Math.round((again.deadline - again.now) / 60_000)).toBe(15);
    await saveAnswers(people.Ann!, id, { device: D, events: [], answers: [{ q: t.q[2]!, r: ["7.25"], m: false, s: 9, t: 5 }] }, true);
    expect((await scores(t.testId)).Ann).toEqual([8, 1]);
    await releaseResults(c.teacher, t.testId);
    await expect(giveExtraTime(c.teacher, t.testId, { attemptId: id }, 5)).rejects.toThrow(/released/);
    await expect(giveExtraTime(c.teacher, t.testId, {}, 5)).rejects.toThrow(/Nobody/);
  });
});

describe("who can see reports", () => {
  it("lets a section's teacher read, but not change, a test somebody else gave", async () => {
    const t = await makeTest(c);
    await addStaff(c.admin, { name: "Uma", loginId: `u${t.tag}`, role: "teacher" });
    const uma: Actor = { tenantId: c.id, userId: (await listStaff(c.admin)).find((s) => s.name === "Uma")!.id, name: "Uma", loginId: "u", role: "teacher" };
    await expect(getMarks(uma, t.testId)).rejects.toThrow(/no longer exists/);
    await assignTeacher(c.admin, { teacherId: uma.userId, sectionId: c.sectionId, subjectId: "chemistry" });
    const seen = await getMarks(uma, t.testId);
    expect([seen.manage, seen.rows.length]).toEqual([false, 5]);
    expect((await getReport(uma, t.testId)).manage).toBe(false);
    expect((await listTests(uma)).find((x) => x.id === t.testId)!.manage).toBe(false);
    for (const run of [() => correctKey(uma, t.testId, t.q[0]!, { action: "cancel", correct: [], answer: null, tolerance: 0, reason: "abc" }), () => releaseResults(uma, t.testId), () => giveExtraTime(uma, t.testId, {}, 5), () => getTest(uma, t.testId)]) await expect((async () => run())()).rejects.toThrow(/no longer exists/);
    // A draft of somebody else stays hidden.
    const draft = await createTest(c.admin, { title: "Hidden", mode: "strict", templateId: null, subjectId: null });
    await expect(getMarks(uma, draft)).rejects.toThrow();
    expect((await listTests(uma)).some((x) => x.id === draft)).toBe(false);
  });
  it("keeps other colleges and students out", async () => {
    const t = await makeTest(c);
    for (const run of [getMarks, getReport, getLive]) {
      await expect(run(other.admin, t.testId)).rejects.toThrow(/no longer exists/);
      await expect((async () => run(people.Ann!, t.testId))()).rejects.toThrow(ForbiddenError);
    }
    await expect((async () => getCollegeReport(c.teacher))()).rejects.toThrow(ForbiddenError);
    await expect((async () => getOwnResult(c.admin, t.testId))()).rejects.toThrow(ForbiddenError);
    expect((await getCollegeReport(other.admin)).tests).toEqual([]);
  });
});

describe("the college report", () => {
  it("averages strict tests by section and subject", async () => {
    const root = await makePlatformAdmin();
    const d = await makeCollege(root);
    const t = await makeTest(d);
    const s = await startAttempt(d.student, { testId: t.testId, device: D, code: "", takeOver: false });
    if (s.kind !== "started") throw new Error();
    await saveAnswers(d.student, s.attemptId, { device: D, events: [], answers: [{ q: t.q[0]!, r: ["b"], m: false, s: 1, t: 1 }] }, true);
    const p = await makeTest(d, { mode: "practice" }); // must not count
    const r = await getCollegeReport(d.admin);
    expect(r.tests.map((x) => [x.testId, x.n, x.students, Math.round(x.percent ?? 0)])).toEqual([[t.testId, 1, 1, 33]]);
    expect(r.tests.some((x) => x.testId === p.testId)).toBe(false);
    expect(r.accuracy.map((x) => ({ ...x }))).toEqual([{ sectionId: d.sectionId, subject: "physics", right: 1, wrong: 0, blank: 2 }]);
  });
});
