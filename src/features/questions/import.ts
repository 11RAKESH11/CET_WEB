import { UserError } from "@/lib/errors";
import { makeTemplate, readSheet } from "@/lib/sheet";
import { fingerprintOf, questionInput, type QuestionInput, type sourceTypes } from "./input";
import { inBank, type Scope } from "./scope";
import { findRepeats, getSyllabus, insertQuestions, type Syllabus } from "./service";

export const MAX_ROWS = 500;
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const HEADERS = ["Class", "Chapter", "Topic", "Type", "Difficulty", "Question", ...LETTERS.map((l) => `Option ${l}`), "Correct answer", "Tolerance", "Explanation"];
const at = (cells: string[], header: string) => cells[HEADERS.indexOf(header)] ?? "";

export type RawQuestion = { row: number; cells: string[]; dateIn?: string };
export type Batch = { subjectId: string; sourceType: (typeof sourceTypes)[number]; sourceDetail: string; rightsConfirmed: boolean };
export type CheckedQuestion = { row: number; errors: string[]; input?: QuestionInput; summary: string };

export async function questionTemplate(scope: Scope, subjectId: string) {
  const subject = (await getSyllabus(scope)).find((s) => s.id === subjectId);
  if (!subject) throw new UserError("Choose a subject from the list.");
  const wide = ["Question", "Explanation"];
  return makeTemplate("Questions", HEADERS.map((header) => ({ header, width: wide.includes(header) ? 50 : 18 })), {
    name: "Chapters and topics",
    columns: [{ header: "Class", width: 10 }, { header: "Chapter", width: 45 }, { header: "Topic", width: 40 }],
    rows: subject.chapters.flatMap((c) => (c.topics.length ? c.topics.map((t) => [c.level, c.name, t.name]) : [[c.level, c.name, ""]])),
  });
}

export const parseQuestionFile = (file: File): Promise<RawQuestion[]> => readSheet(file, HEADERS, MAX_ROWS, "questions");

const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
const levels: Record<string, "I PU" | "II PU"> = {
  "i pu": "I PU", "1 pu": "I PU", "1st pu": "I PU", "1": "I PU", "11": "I PU", "ii pu": "II PU", "2 pu": "II PU", "2nd pu": "II PU", "2": "II PU", "12": "II PU",
};
const types: Record<string, QuestionInput["type"]> = { single: "single", "single correct": "single", mcq: "single", multiple: "multiple", "multiple correct": "multiple", numerical: "numerical", number: "numerical" };

function readRow({ cells, dateIn }: RawQuestion, batch: Batch, subject: Syllabus[number]) {
  const errors: string[] = [];
  if (dateIn) errors.push(`Excel turned "${dateIn}" into a date. Format the cell as Text and type it again.`);
  const level = levels[plain(at(cells, "Class"))];
  if (!level) errors.push("Class must be I PU or II PU.");
  const name = at(cells, "Chapter");
  const chapter = subject.chapters.find((c) => c.level === level && plain(c.name) === plain(name));
  if (level && !chapter) errors.push(name ? `There is no ${level} ${subject.name} chapter called "${name}".` : "Chapter is missing.");
  const topicName = at(cells, "Topic");
  const topic = chapter?.topics.find((t) => plain(t.name) === plain(topicName));
  if (chapter && topicName && !topic) errors.push(`"${chapter.name}" has no topic called "${topicName}".`);

  const filled = LETTERS.map((l) => ({ id: l.toLowerCase(), text: at(cells, `Option ${l}`) }));
  const options = filled.filter((o) => o.text);
  if (filled.slice(0, options.length).some((o) => !o.text)) errors.push("Fill the options in order, without gaps.");
  const answer = at(cells, "Correct answer");
  const letters = answer.toUpperCase().split(/[\s,;&]+/).filter(Boolean);
  const givenType = at(cells, "Type");
  const type = givenType ? types[plain(givenType)] : !options.length ? "numerical" : letters.length > 1 ? "multiple" : "single";
  if (!type) errors.push("Type must be single, multiple or numerical.");
  if (type === "numerical" && options.length) errors.push("A numerical question has no options.");
  if (!answer) errors.push("Correct answer is missing.");
  else if (type && type !== "numerical" && letters.some((l) => !LETTERS.includes(l))) errors.push("Correct answer must be option letters, such as B or A, C.");

  const number = (text: string) => (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN);
  const parsed = questionInput.safeParse({
    subjectId: subject.id,
    chapterId: chapter?.id ?? "00000000-0000-4000-8000-000000000000", // a missing chapter is reported above
    topicId: topic?.id ?? null,
    difficulty: plain(at(cells, "Difficulty")) || "medium",
    type: type ?? "single",
    stem: at(cells, "Question"),
    options: type === "numerical" ? [] : options,
    correct: letters.map((l) => l.toLowerCase()),
    numericAnswer: type === "numerical" ? number(answer) : null,
    tolerance: at(cells, "Tolerance") ? number(at(cells, "Tolerance")) : 0,
    explanation: at(cells, "Explanation"),
    sourceType: batch.sourceType, sourceDetail: batch.sourceDetail, rightsConfirmed: batch.rightsConfirmed,
  });
  // A bad or missing answer is already explained above in clearer words.
  if (!parsed.success && !errors.length) errors.push(...new Set(parsed.error.issues.map((i) => i.message)));
  return { errors, input: parsed.success && !errors.length ? parsed.data : undefined };
}

/** Runs for the preview and again when saving. */
export async function checkQuestionRows(scope: Scope, rows: RawQuestion[], batch: Batch): Promise<CheckedQuestion[]> {
  if (rows.length > MAX_ROWS) throw new UserError(`One upload can hold ${MAX_ROWS} questions.`);
  const subject = (await getSyllabus(scope)).find((s) => s.id === batch.subjectId);
  if (!subject) throw new UserError("Choose a subject from the list.");
  if (batch.sourceType !== "original" && !batch.sourceDetail.trim()) throw new UserError("Say where these questions came from, including the licence if there is one.");
  if (!batch.rightsConfirmed) throw new UserError("Confirm that you have the right to use these questions.");
  const checked = rows.map((r) => ({ row: r.row, summary: at(r.cells, "Question").slice(0, 120), ...readRow(r, batch, subject) }));
  const print = new Map(checked.flatMap((c) => (c.input ? [[c, fingerprintOf(c.input)] as const] : [])));
  const inBankAlready = await findRepeats(scope, [...print.values()]);
  const seen = new Map<string, number>();
  for (const [c, f] of print) {
    const earlier = seen.get(f);
    if (earlier) c.errors.push(`This repeats row ${earlier}.`);
    else if (inBankAlready.has(f)) c.errors.push("This question is already in your bank.");
    else seen.set(f, c.row);
    if (c.errors.length) c.input = undefined;
  }
  return checked;
}

/** Everything goes to review. Nothing imported can skip approval. */
export async function importQuestions(scope: Scope, rows: RawQuestion[], batch: Batch): Promise<number> {
  const checked = await checkQuestionRows(scope, rows, batch);
  const problem = checked.find((c) => c.errors.length);
  if (problem) throw new UserError(`Row ${problem.row}: ${problem.errors[0]} Nothing was added. Upload the file again.`);
  if (!checked.length) throw new UserError("There are no questions to add.");
  await inBank(scope, async (bank) => {
    await insertQuestions(bank, checked.map((c) => c.input!), true);
    await bank.log("question.imported", { subject: batch.subjectId, count: checked.length });
  });
  return checked.length;
}
