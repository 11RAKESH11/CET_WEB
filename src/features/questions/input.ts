import { createHash } from "node:crypto";
import { z } from "zod";
import { equationProblem } from "@/lib/math";

export const difficulties = ["easy", "medium", "hard"] as const;
export const questionTypes = ["single", "multiple", "numerical"] as const;
export const sourceTypes = ["original", "commissioned", "open_licence", "official_paper", "other", "ai_draft"] as const;

const imageId = /!\[[^\]]*\]\(media:([0-9a-f-]{36})\)/g;
export const imagesIn = (...texts: string[]) => [...new Set(texts.flatMap((t) => [...t.matchAll(imageId)].map((m) => m[1]!)))];

const content = (label: string, max: number) =>
  z.string().trim().max(max, `${label} can have at most ${max} characters.`).superRefine((text, ctx) => {
    const problem = equationProblem(text);
    if (problem) ctx.addIssue({ code: "custom", message: `${label}: ${problem}` });
  });

export const questionInput = z
  .object({
    subjectId: z.string().min(1, "Choose a subject."),
    chapterId: z.uuid("Choose a chapter."),
    topicId: z.uuid("Choose a topic from the list.").nullable(),
    difficulty: z.enum(difficulties, "Choose a difficulty."),
    type: z.enum(questionTypes, "Choose a question type."),
    stem: content("Question", 5000).refine((s) => s.length > 0, "Write the question."),
    options: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{1,8}$/), text: content("Option", 1000) })).max(6, "Use at most 6 options."),
    correct: z.array(z.string()),
    numericAnswer: z.number("Enter the answer as a number.").nullable(),
    tolerance: z.number("Enter the tolerance as a number.").min(0, "Tolerance cannot be negative."),
    explanation: content("Explanation", 5000),
    sourceType: z.enum(sourceTypes, "Choose where the question came from."),
    sourceDetail: z.string().trim().max(300, "Source details can have at most 300 characters."),
    rightsConfirmed: z.boolean(),
  })
  .superRefine((q, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (q.sourceType !== "original" && !q.sourceDetail) fail("Say where the question came from, including the licence if it has one.");
    if (q.type === "numerical") {
      if (q.numericAnswer === null || !Number.isFinite(q.numericAnswer)) fail("Enter the answer as a number.");
      return;
    }
    if (q.options.length < 2) fail("Add at least 2 options.");
    if (q.options.some((o) => !o.text)) fail("Fill in every option, or remove the empty ones.");
    if (new Set(q.options.map((o) => o.id)).size !== q.options.length) fail("Two options have the same ID. Reload the page.");
    if (new Set(q.options.map((o) => o.text)).size !== q.options.length) fail("Two options are the same.");
    if (q.correct.some((c) => !q.options.some((o) => o.id === c))) fail("The correct answer must be one of the options.");
    if (!q.correct.length) fail("Mark the correct answer.");
    if (q.type === "single" && q.correct.length > 1) fail("Mark only one correct answer, or change the type to multiple correct.");
  })
  // Keep only the parts that belong to this type.
  .transform((q): typeof q => (q.type === "numerical" ? { ...q, options: [], correct: [] } : { ...q, correct: [...new Set(q.correct)].sort(), numericAnswer: null, tolerance: 0 }));

export type QuestionInput = z.infer<typeof questionInput>;

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
export const fingerprintOf = (q: Pick<QuestionInput, "stem" | "options">) =>
  createHash("sha256").update([plain(q.stem), ...q.options.map((o) => plain(o.text)).sort()].join("\n")).digest("hex");
