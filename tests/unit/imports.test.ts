import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import JSZip from "jszip";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pgCode } from "@/db/errors";
import { questionVersions, questions } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { addStaff, assignTeacher, listStaff } from "@/features/people/service";
import { mostCost } from "@/features/imports/ai";
import { discardBatch, getBatch, importPaper, listBatches, removeItem, saveItem, sendItems, startDraft, type PaperMeta } from "@/features/imports/batches";
import { getAllowance, reserve } from "@/features/imports/budget";
import { append, plainText, toLatex } from "@/features/imports/equation";
import { readQuestions } from "@/features/imports/paper";
import { readPdf } from "@/features/imports/pdf";
import { readWord, table } from "@/features/imports/word";
import { child, readXml } from "@/features/imports/xml";
import type { Scope } from "@/features/questions/scope";
import { getQuestion, getSyllabus, listQuestions, reviewQuestions } from "@/features/questions/service";
import { addQuestions, createTest, getTest } from "@/features/tests/service";
import { equationProblem } from "@/lib/math";
import { asked, startFakeAi } from "../fake-ai";
import { makeCollege, makePlatformAdmin, owner } from "./helpers";

const file = (name: string) => readFileSync(`tests/fixtures/${name}`);
const upload = (name: string) => new File([new Uint8Array(file(name))], name);
const word = (lines: string[]) => readQuestions({ lines, wrapped: false });
const pdf = (lines: string[]) => readQuestions({ lines, wrapped: true });
const abcd = ["(a) one", "(b) two", "(c) three", "(d) four"];

describe("Word files saved by Word", () => {
  it("keep equations, powers, the picture and the answer key", async () => {
    const paper = await readWord(file("typed.docx"));
    const q = readQuestions(paper);
    expect(q.map((x) => [x.number, x.options.length, x.correct.join() || x.numericAnswer, x.notes.length])).toEqual([[1, 4, "b", 0], [2, 4, "a", 0], [3, 4, "b", 0], [4, 0, "8", 0], [5, 4, "c", 0]]);
    expect(q[0]!.stem).toContain("$f=\\frac{1}{2\\pi \\sqrt{LC}}$");
    expect(q[1]!.options[0]!.text).toBe("1.6 × 10$^{-19}$ C");
    expect(q[2]!.stem).toContain(`![Picture](media:${paper.pictures[0]!.id})`);
    expect(q[3]!.stem).toContain("$\\int_{0}^{2} x^{2}dx$");
    expect(q[4]!.stem).toBe("In H$_{2}$SO$_{4}$, the oxidation number of sulphur is");
    for (const x of q) for (const t of [x.stem, ...x.options.map((o) => o.text)]) expect(equationProblem(t), t).toBeUndefined();
  });
  it("have their automatic numbers counted", async () => {
    const q = readQuestions(await readWord(file("numbered.docx")));
    expect(q.map((x) => [x.number, x.correct.join(), x.explanation])).toEqual([[1, "b", "Mitochondria carry out aerobic respiration."], [2, "a,c", "Force and velocity have a direction."], [3, "b", ""]]);
    expect(q[2]!.stem).toBe("A price rises from \\$5 to \\$7. The rise is");
  });
});

describe("PDF files", () => {
  it("with two columns are read down each column", async () => {
    const q = readQuestions(await readPdf(file("columns.pdf")));
    expect(q).toHaveLength(30);
    q.forEach((x, i) => expect([x.number, x.options[3]!.text, x.correct[0], x.notes.length]).toEqual([i + 1, `delta ${i + 1}`, "abcd"[i % 4], 0]));
  });
  it("have every damaged equation and lost picture pointed out", async () => {
    const q = readQuestions(await readPdf(file("typed.pdf")));
    expect(q.map((x) => x.notes.length > 0)).toEqual([true, false, true, true, false]);
    expect(q[0]!.notes[0]).toContain("Compare it with the paper");
    for (const x of q) expect(equationProblem(x.stem), x.stem).toBeUndefined();
  });
  it("that are scans or damaged give a clear message", async () => {
    const blank = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>";
    await expect(readPdf(Buffer.from(blank))).rejects.toThrow("probably a scan");
    await expect(readPdf(Buffer.from("%PDF-1.4 rubbish"))).rejects.toThrow("could not be read");
  });
});

describe("finding questions", () => {
  it("copes with numbered statements inside a question", () => {
    const q = word(["1. Consider these statements.", "1. Light is a wave.", "2. Sound is a wave.", "Which are true?", ...abcd, "2. Next question", ...abcd]);
    expect(q.map((x) => [x.number, x.options.length])).toEqual([[1, 4], [2, 4]]);
    expect(q[0]!.stem).toContain("2. Sound is a wave.");
  });
  it("keeps (A) and (R) in assertion questions out of the options", () => {
    const q = word(["7. Assertion (A): Metals conduct.", "Reason (R): They have free electrons.", "(a) Both (A) and (R) are true", "(b) (A) is true but (R) is false", "(c) (A) is false", "(d) Both are false", "Ans: a"]);
    expect(q).toHaveLength(1);
    expect(q[0]!.stem).toContain("Reason (R): They have free electrons.");
    expect(q[0]!.options[1]!.text).toBe("(A) is true but (R) is false");
    expect(q[0]!.correct).toEqual(["a"]);
  });
  it("does not take decimals or answers in words for new questions", () => {
    const q = pdf(["1. The speed is", "2.5 m/s in water. In air it is", "A. 3 B. 4", "A. 3    B. 4    C. 5    D. 6", "Answer: C"]);
    expect(q).toHaveLength(1);
    expect(q[0]!.stem).toContain("2.5 m/s");
  });
  it("reads answer keys in the usual layouts", () => {
    const paper = ["1. x", ...abcd, "2. y", ...abcd, "3. z", ...abcd];
    for (const key of [["1. b 2. c 3. d"], ["1-b, 2-c, 3-d"], ["1 (B)", "2 (C)", "3 (D)"], ["1) b | 2) c | 3) d"], ["1. (b) Because the total charge is conserved here.", "2. c", "3. d"]]) {
      expect(word([...paper, "ANSWER KEY", ...key]).map((x) => x.correct.join()), key[0]).toEqual(["b", "c", "d"]);
    }
    expect(word([...paper, "Hints and Solutions", "1. (b) Because the total charge is conserved here.", "It stays the same."])[0]!.explanation).toBe("Because the total charge is conserved here.\n\nIt stays the same.");
  });
  it("matches two sets that both start at 1 to their own keys", () => {
    const set = (key: string) => ["1. x", ...abcd, "2. y", ...abcd, "Answer key", key];
    expect(word([...set("1. a 2. b"), "1. Another first question", ...abcd, "2. y", ...abcd, "Answers", "1. c 2. d"]).map((x) => x.correct.join())).toEqual(["a", "b", "c", "d"]);
  });
  it("never guesses an answer it cannot match", () => {
    const numberForLetters = word(["1. x", ...abcd, "Ans: 2"])[0]!;
    expect(numberForLetters.correct).toEqual([]);
    expect(numberForLetters.notes[0]).toContain("could not be matched");
    expect(word(["1. x", "(a) one", "(b) two", "Ans: d"])[0]!.correct).toEqual([]);
    expect(word(["1. x", ...abcd])[0]!.correct).toEqual([]);
  });
  it("points out text it left out and missing options", () => {
    const q = word(["1. x", ...abcd, "A stray sentence.", "2. y", "(a) one", "(b) two", "Section B", "3. z", ...abcd]);
    expect(q[0]!.notes[0]).toContain("A stray sentence.");
    expect(q[1]!.notes).toEqual(["Only 2 options were found."]);
    expect(q[1]!.options[1]!.text).toBe("two");
  });
  it("tells answer keys, options and real tables apart", () => {
    expect(table([["Q", "1", "2"], ["Ans", "b", "a"]])).toEqual(["1. b  2. a"]);
    expect(table([["(a) x", "(b) y"], ["(c) z", "(d) w"]])).toEqual(["(a) x\t(b) y", "(c) z\t(d) w"]);
    expect(table([["Column I", "Column II"], ["(a) Force", "(i) newton"]])[0]).toContain("| (a) Force | (i) newton |");
  });
});

describe("equations", () => {
  const omml = (inner: string) => toLatex(child(readXml(`<m:oMath>${inner}</m:oMath>`), "m:oMath")!);
  const r = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
  it("become LaTeX that can be shown", () => {
    const cases: [string, string][] = [
      [`<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr><m:e>${r("x")}</m:e></m:d>`, "\\left[x\\right]"],
      [`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e>${r("x")}</m:e></m:d>`, "\\left\\{x\\right."],
      [`<m:m><m:mr><m:e>${r("1")}</m:e><m:e>${r("0")}</m:e></m:mr><m:mr><m:e>${r("0")}</m:e><m:e>${r("1")}</m:e></m:mr></m:m>`, "\\begin{matrix}1 & 0 \\\\ 0 & 1\\end{matrix}"],
      [`<m:acc><m:accPr><m:chr m:val="⃗"/></m:accPr><m:e>${r("F")}</m:e></m:acc>`, "\\vec{F}"],
      [`<m:func><m:fName>${r("sin")}</m:fName><m:e>${r("θ")}</m:e></m:func>`, "\\sin {\\theta }"],
      [`<m:func><m:fName><m:limLow><m:e>${r("lim")}</m:e><m:lim>${r("x→0")}</m:lim></m:limLow></m:fName><m:e>${r("x")}</m:e></m:func>`, "\\lim_{x\\to 0} x"],
      [`<m:rad><m:deg>${r("3")}</m:deg><m:e>${r("x")}</m:e></m:rad>`, "\\sqrt[3]{x}"],
      [`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${r("i=1")}</m:sub><m:sup>${r("n")}</m:sup><m:e>${r("i")}</m:e></m:nary>`, "\\sum_{i=1}^{n} i"],
      [r("𝑎=50%"), "a=50\\%"],
    ];
    for (const [xml, tex] of cases) { expect(omml(xml)).toBe(tex); expect(equationProblem(`$${tex}$`), tex).toBeUndefined(); }
  });
  it("never join into $$, and signs in ordinary text stay as typed", () => {
    expect(append("$x$", "$^{2}$")).toBe("$x ^{2}$");
    expect(append("costs \\$", "$x$")).toBe("costs \\$$x$");
    expect(plainText("a*b costs $5 <b>")).toBe("a\\*b costs \\$5 \\<b>");
  });
});

describe("hostile files", () => {
  const docx = async (document: string | Buffer) => { const z = new JSZip(); z.file("word/document.xml", document); return z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }); };
  it("cannot expand without limit", async () => {
    await expect(readWord(await docx('<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document/>'))).rejects.toThrow("could not be read");
    await expect(readWord(await docx(Buffer.alloc(60 * 1024 * 1024, 32)))).rejects.toThrow("too large");
  });
  it("that are not Word files are refused", async () => {
    await expect(readWord(Buffer.from("PK nonsense"))).rejects.toThrow("could not be read");
    await expect(readWord(await docx("<w:other/>"))).rejects.toThrow("could not be read");
  });
});

let c: Awaited<ReturnType<typeof makeCollege>>, other: typeof c, platform: Awaited<ReturnType<typeof makePlatformAdmin>>;
let teacher: Scope, meta: PaperMeta;
beforeAll(async () => {
  platform = await makePlatformAdmin();
  c = await makeCollege(platform);
  other = await makeCollege(platform);
  teacher = { area: "college", actor: c.teacher };
  const chapter = (await getSyllabus(teacher))[0]!.chapters.find((x) => x.name === "Electric Charges and Fields")!;
  meta = { subjectId: "physics", chapterId: chapter.id, difficulty: "medium", sourceType: "original", sourceDetail: "" };
});
afterAll(() => owner.end());

describe("no imported question can skip approval", () => {
  it("goes from the file to review, and only an approved one can enter a test", async () => {
    const id = await importPaper(teacher, upload("typed.docx"), meta);
    const batch = (await getBatch(teacher, id))!;
    expect(batch.items.map((i) => i.problems)).toEqual([[], [], [], [], []]);
    expect((await listQuestions(teacher, { bank: "own", search: "resonant frequency" })).total).toBe(0); // not in the bank yet
    const ids = batch.items.map((i) => i.id);
    await expect(sendItems(teacher, id, ids, false)).rejects.toThrow("Confirm that you have the right");
    expect(await sendItems(teacher, id, ids, true)).toEqual({ sent: 5, left: 0 });
    expect(await getBatch(teacher, id)).toBeUndefined();
    await expect(sendItems(teacher, id, ids, true)).rejects.toThrow("no longer here"); // pressed twice

    const [row] = (await listQuestions(teacher, { bank: "own", search: "resonant frequency" })).rows;
    expect([row!.status, row!.liveVersionId]).toEqual(["in_review", null]);
    const testId = await createTest(c.teacher, { title: "T", mode: "strict", templateId: null, subjectId: "physics" });
    const section = (await getTest(c.teacher, testId)).sections[0]!.id;
    await expect(addQuestions(c.teacher, testId, section, [row!.id])).rejects.toThrow();
    const { question } = (await getQuestion(teacher, row!.id))!;
    await reviewQuestions(teacher, [{ questionId: row!.id, versionId: question.versionId, revision: question.revision }], "approve");
    await addQuestions(c.teacher, testId, section, [row!.id]);
  });

  it("is held back until its notes are cleared and it is complete", async () => {
    const id = await importPaper(teacher, upload("typed.pdf"), meta);
    const [first] = (await getBatch(teacher, id))!.items;
    await saveItem(teacher, id, first!.id, { stem: "A new stem", correct: [] }, false);
    await expect(sendItems(teacher, id, [first!.id], true)).rejects.toThrow("Question 1: check the note");
    await saveItem(teacher, id, first!.id, {}, true);
    expect((await getBatch(teacher, id))!.items[0]!.problems).toEqual(["Mark the correct answer."]);
    await expect(sendItems(teacher, id, [first!.id], true)).rejects.toThrow("Question 1: Mark the correct answer.");
    await saveItem(teacher, id, first!.id, { correct: ["b"] }, false);
    expect(await sendItems(teacher, id, [first!.id], true)).toEqual({ sent: 1, left: 4 });
    // The Word version of question 2 is already in the bank.
    expect((await getBatch(teacher, id))!.items[0]!.problems[0]).toContain("already in your bank");
    await expect(sendItems(teacher, id, [(await getBatch(teacher, id))!.items[0]!.id], true)).rejects.toThrow("already in your bank");
    await removeItem(teacher, id, (await getBatch(teacher, id))!.items[0]!.id);
    expect((await getBatch(teacher, id))!.items).toHaveLength(3);
  });

  it("is refused by the database itself", async () => {
    const id = await importPaper(teacher, upload("numbered.docx"), meta);
    await sendItems(teacher, id, [(await getBatch(teacher, id))!.items[0]!.id], true);
    const [q] = (await listQuestions(teacher, { bank: "own", search: "organelle" })).rows;
    const codeOf = (run: Parameters<typeof withTenant>[1]) => withTenant(c.id, run).then(() => "no error", (e) => pgCode(e) ?? String(e));
    expect(await codeOf((tx) => tx.insert(questionVersions).values({ tenantId: c.id, questionId: q!.id, number: 2, type: "single", status: "approved", authorId: c.teacherId, authorName: "x" }))).toBe("42501");
    expect(await codeOf((tx) => tx.update(questions).set({ liveVersionId: q!.versionId }).where(eq(questions.id, q!.id)))).toBe("42501");
    await withTenant(c.id, (tx) => tx.update(questionVersions).set({ status: "draft" }).where(eq(questionVersions.id, q!.versionId)));
    expect(await codeOf((tx) => tx.update(questionVersions).set({ status: "approved" }).where(eq(questionVersions.id, q!.versionId)))).toBe("42501");
  });

  it("belongs only to the person who imported it", async () => {
    const id = await importPaper(teacher, upload("columns.pdf"), meta);
    const strangers: Scope[] = [{ area: "college", actor: c.admin }, { area: "college", actor: other.teacher }, { area: "platform", actor: platform }];
    for (const s of strangers) {
      expect(await getBatch(s, id)).toBeUndefined();
      expect((await listBatches(s)).some((b) => b.id === id)).toBe(false);
      await expect(removeItem(s, id, id)).rejects.toThrow("no longer here");
      await discardBatch(s, id);
    }
    expect((await getBatch(teacher, id))!.items).toHaveLength(30);
    await expect(importPaper({ area: "college", actor: c.student }, upload("typed.docx"), meta)).rejects.toThrow();
  });

  it("follows the teacher's subjects, and wrong files are explained", async () => {
    await addStaff(c.admin, { name: "Chem", loginId: "chem", role: "teacher" });
    const chem = (await listStaff(c.admin)).find((s) => s.loginId === "chem")!.id;
    await assignTeacher(c.admin, { teacherId: chem, sectionId: c.sectionId, subjectId: "chemistry" });
    await expect(importPaper({ area: "college", actor: { ...c.teacher, userId: chem } }, upload("typed.docx"), meta)).rejects.toThrow("Choose a chapter from this subject");
    await expect(importPaper(teacher, new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])], "x.docx"), meta)).rejects.toThrow("old Word file");
    await expect(importPaper(teacher, new File(["hello there"], "x.pdf"), meta)).rejects.toThrow("Choose a Word document");
    await expect(importPaper(teacher, upload("typed.docx"), { ...meta, sourceType: "other" })).rejects.toThrow("Say where");
  });
});

describe("AI drafting", () => {
  let ai: Awaited<ReturnType<typeof startFakeAi>>;
  const draft = (note = "", changes: object = {}, scope = teacher) => startDraft(scope, { subjectId: "physics", chapterId: meta.chapterId, topicId: null, difficulty: "easy", type: "single", count: 3, note, ...changes });
  beforeAll(async () => {
    ai = await startFakeAi();
    Object.assign(process.env, { ANTHROPIC_BASE_URL: ai.url, ANTHROPIC_API_KEY: "test-only" });
  });
  beforeEach(async () => { process.env.AI_MONTHLY_BUDGET_USD = "50"; await owner`delete from ai_runs`; asked.length = 0; });
  afterAll(() => ai.close());

  it("holds back any question whose answer the second check disputes", async () => {
    const { id, finish } = await draft("tag-one");
    expect((await getBatch(teacher, id))!.status).toBe("working");
    expect((await getAllowance(teacher)).spent).toBeCloseTo(mostCost(3)); // set aside while it runs
    await finish();
    const batch = (await getBatch(teacher, id))!;
    expect([batch.status, batch.sourceType, batch.sourceDetail]).toEqual(["ready", "ai_draft", "Claude Opus 5.6"]);
    expect(batch.items.map((i) => [i.correct.join(), i.notes.length, i.problems.length])).toEqual([["b", 0, 0], ["b", 1, 0], ["b", 0, 0]]);
    expect(batch.items[1]!.notes[0]).toContain("different answer: C");
    await expect(sendItems(teacher, id, batch.items.map((i) => i.id), true)).rejects.toThrow("Question 2: check the note");
    await sendItems(teacher, id, [batch.items[0]!.id], true);
    const [row] = (await listQuestions(teacher, { bank: "own", search: "Drafted tag-one 1" })).rows;
    expect([row!.status, row!.liveVersionId, row!.sourceType]).toEqual(["in_review", null, "ai_draft"]);
    // Two requests of 1,000 tokens in and 2,000 out, at $4 and $20 a million.
    const a = await getAllowance(teacher);
    expect(a.spent).toBeCloseTo(0.088);
    expect([a.used, a.limit]).toEqual([3, 100]);
  });

  it("does not show the checker the answers, and sends nothing about the college", async () => {
    await (await draft("about capacitors")).finish();
    const [write, check] = asked;
    expect(write!.content).toContain("about capacitors");
    expect(check!.content).not.toMatch(/Use \$E|correct": |Answer/);
    expect(JSON.stringify(asked)).not.toContain(c.code);
    expect(JSON.stringify(asked)).not.toMatch(/Tara|teacher@|tenant/);
    expect(write!.body).toMatchObject({ model: "claude-opus-5-6", fallbacks: "default" });
  });

  it("compares numerical answers too", async () => {
    const { id, finish } = await draft("", { type: "numerical", count: 2 });
    await finish();
    expect((await getBatch(teacher, id))!.items.map((i) => [i.numericAnswer, i.notes.length])).toEqual([["5", 0], ["5", 1]]);
  });

  it("explains a failure, charges what it cost and gives the questions back", async () => {
    for (const [note, text, cost] of [["refuse", "declined", 0.044], ["cut", "incomplete", 0.044], ["fail", "did not answer", 0]] as const) {
      await owner`delete from ai_runs`;
      const { id, finish } = await draft(note);
      await finish();
      const batch = (await getBatch(teacher, id))!;
      expect([batch.status, batch.message]).toEqual(["failed", expect.stringContaining(text)]);
      const a = await getAllowance(teacher);
      expect(a.spent, note).toBeCloseTo(cost);
      expect(a.used, note).toBe(0);
    }
  });

  it("stops at the monthly budget, even when many start at once", async () => {
    process.env.AI_MONTHLY_BUDGET_USD = String(mostCost(3) * 2.5);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => reserve(teacher, 3, mostCost(3))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    await expect(draft()).rejects.toThrow("reached its limit");
    process.env.AI_MONTHLY_BUDGET_USD = "";
    await expect(draft()).rejects.toThrow("not turned on");
    expect((await getAllowance(teacher)).on).toBe(false);
  });

  it("stops at the plan's limit, which a college cannot change", async () => {
    await owner`insert into ai_runs (tenant_id, person_id, person_name, status, questions, cost_usd) values (${c.id}, ${c.teacherId}, 'x', 'done', 98, 0.1)`;
    await expect(draft()).rejects.toThrow("can draft 2 more questions");
    await expect(withTenant(c.id, (tx) => tx.execute(sql`delete from ai_runs`)).catch((e) => { throw new Error(pgCode(e)); })).rejects.toThrow("42501");
    await (await draft("", {}, { area: "college", actor: other.teacher })).finish(); // others are not affected
    await owner`update ai_runs set at = now() - interval '40 days'`;
    expect((await getAllowance(teacher)).used).toBe(0);
  });

  it("shows an interrupted draft as failed", async () => {
    const { id } = await draft();
    await owner`update question_batches set created_at = now() - interval '20 minutes' where id = ${id}`;
    expect((await getBatch(teacher, id))!.status).toBe("failed");
  });
});
