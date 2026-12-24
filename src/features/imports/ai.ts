import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { BatchItem } from "@/db/schema";

// Sends the chapter, the topic and the teacher's own note. Never a student's data, and never the college's name.

const MODEL = "claude-opus-5-6";
export const MODEL_NAME = "Claude Opus 5.6";
/** US dollars for a million tokens. If Claude declines, an older model that costs a little more may answer. */
const PRICE = { input: 4, output: 20 }, FALLBACK_PRICE = { input: 5, output: 25 };
export const MAX_DRAFTS = 10;

const outputLimit = (count: number) => 8000 + 2400 * count;
/** Two requests, each of which may run on both models and use its whole limit. */
export const mostCost = (count: number) => (2 * (outputLimit(count) * (PRICE.output + FALLBACK_PRICE.output) + 20_000 * (PRICE.input + FALLBACK_PRICE.input))) / 1e6;

export type DraftRequest = { subject: string; level: string; chapter: string; topics: { id: string; name: string }[]; topicId: string | null; difficulty: BatchItem["difficulty"]; type: BatchItem["type"]; count: number; note: string };
export class DraftError extends Error {
  constructor(message: string, readonly costUsd: number) { super(message); }
}

const drafted = z.object({
  questions: z.array(z.object({
    topic: z.string().describe("The name of one of the listed topics, or an empty string"),
    stem: z.string(),
    options: z.array(z.string()).describe("Four options without letters. Empty for a numerical question"),
    correct: z.array(z.enum(["A", "B", "C", "D"])).describe("Empty for a numerical question"),
    numeric_answer: z.number().nullable(),
    explanation: z.string(),
  })),
});
const solved = z.object({
  answers: z.array(z.object({
    number: z.number(),
    correct: z.array(z.enum(["A", "B", "C", "D"])),
    numeric_answer: z.number().nullable(),
    problem: z.string().describe("Empty if the question is sound. Otherwise one short sentence"),
  })),
});

const format = `Write mathematics as LaTeX between single dollar signs, for example $v = u + at$. Write chemical formulas as $\\ce{H2SO4}$. Write a literal dollar sign as \\$. Use no other markup, no HTML and no $$.`;
const writer = `You write exam questions for Indian students in classes 11 and 12 who are preparing for Karnataka PU, KCET, NEET and JEE Main. A teacher checks each question before any student sees it.

Every question must be your own. Do not reproduce or lightly reword a question from a past paper, a textbook or a website.
Each question must stay within the given chapter of the NCERT-based syllabus, have exactly one defensible reading, and be answerable without a picture.
State every value a student needs, and any constant whose value matters. Use SI units.
Wrong options should each come from a mistake a student really makes, and should match the right option in length and style. Vary which letter is correct.
Solve each question fully before you fix its answer. The explanation shows the working in a few lines.
${format}`;
const checker = `You check exam questions for Indian students in classes 11 and 12. You are not told the intended answers. Solve each question yourself from the beginning and report your answer.
In "problem", say if a question is ambiguous, lacks a needed value, has no correct option, has more correct options than its type allows, or is factually wrong. Otherwise leave it empty.`;

/** Counts each model's share at its own price, and earlier attempts that were declined. */
function costOf(usage: Anthropic.Beta.BetaUsage, model: string): number {
  type Part = { model?: string | null; input_tokens: number; output_tokens: number; cache_creation_input_tokens: number | null; cache_read_input_tokens: number | null };
  const parts: Part[] = usage.iterations?.length ? (usage.iterations as Part[]) : [{ ...usage, model }];
  return parts.reduce((sum, p) => {
    const price = (p.model ?? model) === MODEL ? PRICE : FALLBACK_PRICE;
    return sum + ((p.input_tokens + (p.cache_creation_input_tokens ?? 0) * 2 + (p.cache_read_input_tokens ?? 0)) * price.input + p.output_tokens * price.output) / 1e6;
  }, 0);
}

async function ask<T extends z.ZodType>(system: string, content: string, schema: T, maxTokens: number): Promise<{ value: z.infer<T>; costUsd: number }> {
  let message;
  try {
    const client = new Anthropic({ maxRetries: 1, timeout: 6 * 60_000 });
    message = await client.beta.messages
      .stream({
        model: MODEL, max_tokens: maxTokens, system, messages: [{ role: "user", content }],
        output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
        // Biology questions are sometimes declined by mistake. Another model then answers in the same request.
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      })
      .finalMessage();
  } catch (e) {
    console.error("AI drafting failed:", e instanceof Error ? `${e.name}: ${e.message}` : e);
    // An error status means that nothing was produced. After a lost connection the cost is unknown, so the most it could be is kept.
    const refused = e instanceof Anthropic.APIError && e.status !== undefined;
    const lost = refused ? 0 : (maxTokens * (PRICE.output + FALLBACK_PRICE.output)) / 1e6;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new DraftError("The AI account is not set up correctly on the server. Tell the platform admin.", 0);
    if (e instanceof Anthropic.RateLimitError) throw new DraftError("The AI service is busy. Try again in a few minutes.", 0);
    if (e instanceof Anthropic.APIError) throw new DraftError("The AI service did not answer. Try again in a few minutes.", lost);
    throw new DraftError("AI drafting did not work this time. Try again, and tell the platform admin if it keeps happening.", e instanceof Anthropic.AnthropicError && /authentication|api key|credential/i.test(e.message) ? 0 : lost);
  }
  const costUsd = costOf(message.usage, message.model);
  if (message.stop_reason === "refusal") throw new DraftError("The AI service declined this request. Change the note or the topic, or write these questions yourself.", costUsd);
  if (message.stop_reason !== "end_turn" || !message.parsed_output) throw new DraftError("The AI reply was incomplete, so nothing was kept. Try again with fewer questions.", costUsd);
  return { value: message.parsed_output, costUsd };
}

const typeText = { single: "Four options, exactly one correct.", multiple: "Four options, with two or three correct.", numerical: "No options. The answer is one number, and the question says which unit and how many decimal places to give." };
const letters = "ABCD";
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 0.01 + 1e-12;

/** Drafts questions, then has them solved again without the answers. Any disagreement becomes a note for the teacher. */
export async function draftQuestions(r: DraftRequest): Promise<{ items: Omit<BatchItem, "id" | "chapterId">[]; costUsd: number }> {
  const topic = r.topics.find((t) => t.id === r.topicId);
  const first = await ask(
    writer,
    `Write ${r.count} ${r.count === 1 ? "question" : "different questions"}.
Subject: ${r.subject}, class ${r.level === "I PU" ? 11 : 12}
Chapter: ${r.chapter}
${topic ? `Topic: ${topic.name}` : `Topics in this chapter, to be spread across: ${r.topics.map((t) => t.name).join("; ") || "none listed"}`}
Difficulty: ${r.difficulty}
Type: ${typeText[r.type]}${r.note ? `\n\nThe teacher's note about these questions:\n<note>\n${r.note}\n</note>` : ""}`,
    drafted, outputLimit(r.count),
  );
  const list = first.value.questions.slice(0, r.count);
  if (!list.length) throw new DraftError("The AI reply had no questions in it. Try again.", first.costUsd);

  let check: Awaited<ReturnType<typeof ask<typeof solved>>> | undefined, checkCost = 0;
  try {
    check = await ask(checker, list.map((q, i) => `Question ${i + 1} (${r.type === "numerical" ? "numerical" : r.type === "single" ? "one correct option" : "one or more correct options"})\n${q.stem}\n${q.options.map((o, j) => `${letters[j]}. ${o}`).join("\n")}`).join("\n\n"), solved, outputLimit(r.count));
    checkCost = check.costUsd;
  } catch (e) {
    if (!(e instanceof DraftError)) throw e;
    checkCost = e.costUsd;
  }

  const items = list.map((q, i): Omit<BatchItem, "id" | "chapterId"> => {
    const correct = [...new Set(q.correct)].sort();
    const notes: string[] = [];
    const second = check?.value.answers.find((a) => a.number === i + 1);
    if (!second) notes.push("The second AI check did not run for this question. Solve it yourself.");
    else if (r.type === "numerical" ? q.numeric_answer === null || second.numeric_answer === null || !near(q.numeric_answer, second.numeric_answer) : [...new Set(second.correct)].sort().join() !== correct.join()) {
      notes.push(`A second AI check got a different answer: ${r.type === "numerical" ? second.numeric_answer ?? "none" : second.correct.join(", ") || "none"}. Solve it yourself.`);
    }
    if (second?.problem.trim()) notes.push(`A second AI check found a problem: ${second.problem.trim().slice(0, 300)}`);
    return {
      notes, topicId: topic?.id ?? r.topics.find((t) => t.name.toLowerCase() === q.topic.trim().toLowerCase())?.id ?? null, difficulty: r.difficulty, type: r.type, stem: q.stem.trim(),
      options: r.type === "numerical" ? [] : q.options.slice(0, 4).map((text, j) => ({ id: letters[j]!.toLowerCase(), text: text.trim() })),
      correct: r.type === "numerical" ? [] : correct.map((l) => l.toLowerCase()),
      numericAnswer: r.type === "numerical" && q.numeric_answer !== null ? String(q.numeric_answer) : "", tolerance: "0", explanation: q.explanation.trim(),
    };
  });
  return { items, costUsd: first.costUsd + checkCost };
}
