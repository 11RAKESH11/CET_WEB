import { and, eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgCode } from "@/db/errors";
import { answerKeys, questions, questionTexts, questionVersions } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { checkQuestionRows, importQuestions, parseQuestionFile, questionTemplate, type Batch } from "@/features/questions/import";
import { questionInput } from "@/features/questions/input";
import type { Scope } from "@/features/questions/scope";
import { createQuestion, deleteQuestion, getCoverage, getQuestion, listQuestions, readImage, reviewQuestions, saveImage, setArchived, updateQuestion } from "@/features/questions/service";
import { addChapter, addTopic, removeChapter } from "@/features/syllabus/service";
import { getSyllabus } from "@/features/questions/service";
import { ForbiddenError } from "@/lib/errors";
import { equationProblem } from "@/lib/math";
import { makeCollege, makePlatformAdmin, owner, png, sampleQuestion } from "./helpers";

let c: Awaited<ReturnType<typeof makeCollege>>; // Basic plan: no shared bank
let pro: typeof c;
let teacher: Scope, admin: Scope, platform: Scope;
beforeAll(async () => {
  const root = await makePlatformAdmin();
  platform = { area: "platform", actor: root };
  c = await makeCollege(root);
  pro = await makeCollege(root, "pro");
  teacher = { area: "college", actor: c.teacher };
  admin = { area: "college", actor: c.admin };
});
afterAll(() => owner.end());

const load = async (scope: Scope, id: string) => (await getQuestion(scope, id))!.question;
const seen = (q: { id: string; versionId: string; revision: number }) => ({ questionId: q.id, versionId: q.versionId, revision: q.revision });
async function approved(scope: Scope, changes = {}) {
  const id = await createQuestion(scope, await sampleQuestion(scope, changes), true);
  await reviewQuestions(scope, [seen(await load(scope, id))], "approve");
  return id;
}

describe("who can use the bank", () => {
  it("keeps students out", async () => {
    const student: Scope = { area: "college", actor: c.student };
    for (const attempt of [() => listQuestions(student, { bank: "own" }), () => getSyllabus(student), () => saveImage(student, png())]) await expect((async () => attempt())()).rejects.toThrow(ForbiddenError);
  });
  it("limits teachers to their subjects", async () => {
    expect((await getSyllabus(teacher)).map((s) => s.id)).toEqual(["physics"]);
    const maths = (await getSyllabus(admin)).find((s) => s.id === "mathematics")!;
    const input = await sampleQuestion(teacher, { subjectId: "mathematics", chapterId: maths.chapters[0]!.id, topicId: null, stem: "Maths only" });
    await expect(createQuestion(teacher, input, false)).rejects.toThrow(ForbiddenError);
    const id = await createQuestion(admin, input, true);
    expect(await getQuestion(teacher, id)).toBeUndefined();
    expect((await listQuestions(teacher, { bank: "own", search: "Maths only" })).total).toBe(0);
    await expect(reviewQuestions(teacher, [seen(await load(admin, id))], "approve")).rejects.toThrow(ForbiddenError);
  });
  it("rejects a chapter from another subject and a topic from another chapter", async () => {
    const all = await getSyllabus(admin);
    const other = all.find((s) => s.id === "biology")!.chapters[0]!;
    await expect(createQuestion(admin, await sampleQuestion(admin, { chapterId: other.id, topicId: null }), false)).rejects.toThrow(/chapter from this subject/);
    await expect(createQuestion(admin, await sampleQuestion(admin, { topicId: other.topics[0]!.id }), false)).rejects.toThrow(/topic from this chapter/);
  });
});

describe("review and versions", () => {
  it("needs confirmed rights before review", async () => {
    await expect(createQuestion(teacher, await sampleQuestion(teacher, { rightsConfirmed: false }), true)).rejects.toThrow(/right to use/);
    const id = await createQuestion(teacher, await sampleQuestion(teacher, { rightsConfirmed: false }), false);
    // The database refuses too, even if the application code is wrong.
    // The version is approved here first, so that only the missing rights can stop it.
    const forced = withTenant(c.id, async (tx) => {
      for (const status of ["in_review", "approved"] as const) await tx.update(questionVersions).set({ status }).where(eq(questionVersions.questionId, id));
      await tx.update(questions).set({ liveVersionId: questions.latestVersionId }).where(eq(questions.id, id));
    });
    expect(await forced.then(() => "no error", pgCode)).toBe("23514");
  });
  it("keeps the approved version in use, unchanged, until its replacement is approved", async () => {
    const id = await approved(teacher, { stem: "First text" });
    const v1 = await load(teacher, id);
    await updateQuestion(teacher, id, v1, await sampleQuestion(teacher, { stem: "Second text" }), true);
    const inUse = async () => (await listQuestions(teacher, { bank: "own", status: "approved" })).rows.find((r) => r.id === id)!.stem;
    expect(await inUse()).toBe("First text");
    const v2 = await load(teacher, id);
    expect([v2.number, v2.status, v2.stem]).toEqual([2, "in_review", "Second text"]);
    await reviewQuestions(teacher, [seen(v2)], "approve");
    expect(await inUse()).toBe("Second text");
    const [old] = await withTenant(c.id, (tx) => tx.select().from(questionTexts).where(eq(questionTexts.versionId, v1.versionId)));
    expect(old!.stem).toBe("First text");
  });
  it("blocks any change to an approved version in the database", async () => {
    const { versionId } = await load(teacher, await approved(teacher, { stem: "Frozen" }));
    const code = (run: Parameters<typeof withTenant>[1]) => withTenant(c.id, run).then(() => "no error", pgCode);
    expect(await code((tx) => tx.update(questionTexts).set({ stem: "x" }).where(eq(questionTexts.versionId, versionId)))).toBe("42501");
    expect(await code((tx) => tx.update(answerKeys).set({ correctOptions: ["a"] }).where(eq(answerKeys.versionId, versionId)))).toBe("42501");
    expect(await code((tx) => tx.update(questionVersions).set({ status: "draft" }).where(eq(questionVersions.id, versionId)))).toBe("42501");
    expect(await code((tx) => tx.delete(answerKeys).where(eq(answerKeys.versionId, versionId)))).toBe("42501");
  });
  it("will not approve or overwrite text that changed after it was opened", async () => {
    const id = await createQuestion(teacher, await sampleQuestion(teacher, { stem: "Before" }), true);
    const opened = await load(teacher, id);
    await updateQuestion(admin, id, opened, await sampleQuestion(teacher, { stem: "After" }), true);
    await expect(reviewQuestions(teacher, [seen(opened)], "approve")).rejects.toThrow(/changed this question/);
    await expect(updateQuestion(teacher, id, opened, await sampleQuestion(teacher), false)).rejects.toThrow(/changed this question/);
  });
  it("sends back with a note, approves all or none, and deletes only unused questions", async () => {
    const a = await load(teacher, await createQuestion(teacher, await sampleQuestion(teacher, { stem: "A" }), true));
    const b = await load(teacher, await createQuestion(teacher, await sampleQuestion(teacher, { stem: "B" }), true));
    await expect(reviewQuestions(teacher, [seen(b)], "send_back", " ")).rejects.toThrow(/what needs to change/);
    await reviewQuestions(teacher, [seen(b)], "send_back", "Fix the units");
    expect(await load(teacher, b.id)).toMatchObject({ status: "changes_requested", reviewNote: "Fix the units" });
    await expect(reviewQuestions(teacher, [seen(a), seen(b)], "approve")).rejects.toThrow();
    expect((await load(teacher, a.id)).status).toBe("in_review");
    await deleteQuestion(teacher, b.id);
    expect(await getQuestion(teacher, b.id)).toBeUndefined();
    const used = await approved(teacher, { stem: "Used" });
    await expect(deleteQuestion(teacher, used)).rejects.toThrow(/only be archived/);
    await setArchived(teacher, used, true);
    expect((await listQuestions(teacher, { bank: "own", search: "Used" })).total).toBe(0);
    expect((await listQuestions(teacher, { bank: "own", search: "Used", status: "archived" })).total).toBe(1);
  });
});

describe("colleges and the shared bank", () => {
  it("cannot open, change or picture-link another college's questions", async () => {
    const id = await approved({ area: "college", actor: pro.admin }, { stem: "Private to pro" });
    expect(await getQuestion(admin, id)).toBeUndefined();
    await expect(deleteQuestion(admin, id)).rejects.toThrow(/no longer exists/);
    await expect(setArchived(admin, id, true)).rejects.toThrow(/no longer exists/);
    expect(await getQuestion(platform, id)).toBeUndefined(); // the platform admin cannot read college questions either
    const image = await saveImage({ area: "college", actor: pro.admin }, png());
    expect(await readImage({ tenantId: pro.id }, image)).toBeDefined();
    expect(await readImage({ tenantId: c.id }, image)).toBeUndefined();
    expect(await readImage("platform", image)).toBeUndefined();
    await expect(createQuestion(admin, await sampleQuestion(admin, { stem: `![x](media:${image})` }), false)).rejects.toThrow(/picture/);
  });
  it("shows approved shared questions only on plans that include them, and read-only", async () => {
    const proScope: Scope = { area: "college", actor: pro.teacher };
    const id = await approved(platform, { stem: "Shared and approved" });
    const draft = await createQuestion(platform, await sampleQuestion(platform, { stem: "Shared draft" }), true);
    expect((await listQuestions(proScope, { bank: "shared" })).rows.map((r) => r.stem)).toEqual(["Shared and approved"]);
    expect(await getQuestion(proScope, id)).toMatchObject({ editable: false });
    expect(await getQuestion(proScope, draft)).toBeUndefined();
    await expect(deleteQuestion(proScope, id)).rejects.toThrow(/no longer exists/);
    const [changed] = await withTenant(pro.id, (tx) => tx.execute(sql`with u as (update questions set archived = true where id = ${id} returning 1) select count(*)::int as n from u`));
    expect(changed!.n).toBe(0);
    const leaked = await withTenant(pro.id, (tx) => tx.select().from(questionTexts).where(eq(questionTexts.stem, "Shared draft")));
    expect(leaked).toEqual([]);
    expect((await listQuestions(teacher, { bank: "shared" })).total).toBe(0); // Basic plan
    expect(await getQuestion(teacher, id)).toBeUndefined();
    const chapter = (await load(platform, id)).chapterId;
    expect((await getCoverage(proScope)).get(chapter)).toMatchObject({ shared: 1, waiting: 1 });
  });
});

describe("question rules", () => {
  it("explains what is wrong", async () => {
    const base = await sampleQuestion(teacher);
    const problem = (changes: object) => { const r = questionInput.safeParse({ ...base, ...changes }); return r.success ? "" : r.error.issues[0]!.message; };
    expect(problem({})).toBe("");
    expect(problem({ stem: " " })).toMatch(/Write the question/);
    expect(problem({ correct: [] })).toMatch(/Mark the correct/);
    expect(problem({ correct: ["a", "b"] })).toMatch(/only one/);
    expect(problem({ type: "multiple", correct: ["a", "b"] })).toBe("");
    expect(problem({ correct: ["z"] })).toMatch(/one of the options/);
    expect(problem({ options: [{ id: "a", text: "x" }, { id: "b", text: "x" }] })).toMatch(/the same/);
    expect(problem({ type: "numerical" })).toMatch(/as a number/);
    expect(problem({ type: "numerical", numericAnswer: 0 })).toBe("");
    expect(problem({ sourceType: "other" })).toMatch(/where the question came from/);
    expect(problem({ stem: "Find $\\frac{1}{$" })).toMatch(/cannot be read/);
  });
  it("checks equations, chemistry and money", () => {
    expect(equationProblem("$E = mc^2$ and $$\\ce{2H2 + O2 -> 2H2O}$$")).toBeUndefined();
    expect(equationProblem("costs \\$5")).toBeUndefined();
    expect(equationProblem("costs $5")).toMatch(/closing/);
    expect(equationProblem("find $\\Omega \n\n![p](media:x)\n\n$")).toMatch(/broken up/);
    expect(equationProblem("$$\nx^2\n$$\n\nand $a$, $b$ or \\$3")).toBeUndefined();
  });
  it("accepts only real pictures", async () => {
    await expect(saveImage(teacher, new File(["<svg onload=alert(1)>"], "x.png"))).rejects.toThrow(/PNG/);
    await expect(saveImage(teacher, new File([new Uint8Array(1024 * 1024 + 1)], "x.png"))).rejects.toThrow(/1 MB/);
  });
});

describe("Excel import", () => {
  const batch: Batch = { subjectId: "physics", sourceType: "original", sourceDetail: "", rightsConfirmed: true };
  const row = (q: string, over: Partial<Record<number, unknown>> = {}) => {
    const cells: unknown[] = ["II PU", "Electric Charges and Fields", "Gauss's law", "", "", q, "1", "2", "3", "4", "", "", "B", "", "Because"];
    for (const [i, v] of Object.entries(over)) cells[Number(i)] = v;
    return cells;
  };
  async function read(rows: unknown[][]) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await questionTemplate(teacher, "physics")) as unknown as ArrayBuffer);
    // Excel gives a cell a date format when it turns text into a date.
    rows.forEach((r) => book.worksheets[0]!.addRow(r).eachCell((cell) => { if (cell.value instanceof Date) cell.numFmt = "d-mmm"; }));
    return parseQuestionFile(new File([await book.xlsx.writeBuffer()], "q.xlsx"));
  }
  it("explains each bad row", async () => {
    const rows = await read([
      row("Good $x^2$"), row("Wrong chapter", { 1: "Magic" }), row("Wrong topic", { 2: "Magic" }), row("No answer", { 12: "" }), row("Bad letter", { 12: "Z" }), row("Missing option", { 12: "E" }),
      row("Gap", { 7: "" }), row("Broken $\\frac{1}{$"), row("good  $x^2$"), row("Date", { 6: new Date(Date.UTC(2026, 0, 2)) }), row("Number words", { 6: "", 7: "", 8: "", 9: "", 12: "five" }), row("Bad level", { 0: "X" }),
    ]);
    const errors = (await checkQuestionRows(teacher, rows, batch)).map((r) => r.errors.join(" "));
    const expected = [/^$/, /no II PU Physics chapter/, /no topic/, /answer is missing/, /option letters/, /one of the options/, /without gaps/, /cannot be read/, /repeats row 2/, /into a date/, /as a number/, /I PU or II PU/];
    expected.forEach((e, i) => expect(errors[i], `row ${i + 2}`).toMatch(e));
    await expect(importQuestions(teacher, rows, batch)).rejects.toThrow(/Row 3/);
  });
  it("adds good rows to the review queue only, and refuses them twice", async () => {
    const rows = await read([row("Import one", { 0: "2nd PU", 12: "a, c" }), row("Import two", { 6: "", 7: "", 8: "", 9: "", 12: "-1.6e-19", 13: "0.1e-19", 4: "Hard" })]);
    const before = (await listQuestions(teacher, { bank: "own", status: "approved" })).total;
    expect(await importQuestions(teacher, rows, batch)).toBe(2);
    expect((await listQuestions(teacher, { bank: "own", status: "approved" })).total).toBe(before);
    const found = (await listQuestions(teacher, { bank: "own", status: "in_review", search: "Import" })).rows;
    expect(found.find((r) => r.stem === "Import one")).toMatchObject({ type: "multiple", correct: ["a", "c"], topic: "Gauss's law", difficulty: "medium" });
    expect(found.find((r) => r.stem === "Import two")).toMatchObject({ type: "numerical", numericAnswer: -1.6e-19, difficulty: "hard" });
    await expect(importQuestions(teacher, rows, batch)).rejects.toThrow(/already in your bank/);
  });
  it("needs a source, confirmed rights and an allowed subject", async () => {
    await expect(checkQuestionRows(teacher, [], { ...batch, rightsConfirmed: false })).rejects.toThrow(/right to use/);
    await expect(checkQuestionRows(teacher, [], { ...batch, sourceType: "official_paper" })).rejects.toThrow(/came from/);
    await expect(checkQuestionRows(teacher, [], { ...batch, subjectId: "biology" })).rejects.toThrow(/subject/);
  });
  it("handles a full file of 500", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ row: i + 2, cells: row(`Bulk ${i} $x_{${i}}$`).map(String) }));
    expect(await importQuestions(teacher, rows, batch)).toBe(500);
    expect((await listQuestions(teacher, { bank: "own", search: "Bulk", page: 25 })).rows).toHaveLength(20);
  });
});

describe("syllabus", () => {
  it("can grow, but keeps chapters that have questions", async () => {
    if (platform.area !== "platform") return;
    await addChapter(platform.actor, "physics", "II PU", "Communication Systems");
    await expect(addChapter(platform.actor, "physics", "II PU", "Communication Systems")).rejects.toThrow(/already/);
    const find = async (name: string) => (await getSyllabus(platform)).find((s) => s.id === "physics")!.chapters.find((x) => x.name === name);
    await addTopic(platform.actor, (await find("Communication Systems"))!.id, "Modulation");
    await removeChapter(platform.actor, (await find("Communication Systems"))!.id);
    expect(await find("Communication Systems")).toBeUndefined();
    await expect(removeChapter(platform.actor, (await find("Electric Charges and Fields"))!.id)).rejects.toThrow(/cannot be removed/);
    const [any] = await withTenant(c.id, (tx) => tx.select().from(questions).where(and(eq(questions.tenantId, c.id))).limit(1));
    expect(any).toBeDefined();
  });
});
