import type { ChapterMarks, KeyQuestion, KeySection, Marked } from "@/db/schema";

const tidy = (n: number) => Math.round(n * 10000) / 10000;

function markOne(q: KeyQuestion, s: KeySection, response: string[]): Marked {
  if (!response.length) return { status: "blank", marks: 0 };
  const right: Marked = { status: "correct", marks: s.correct };
  const wrong: Marked = { status: "wrong", marks: s.wrong ? -s.wrong : 0 };
  if (q.type === "numerical") {
    const given = Number(response[0]);
    if (!response[0]!.trim() || !Number.isFinite(given) || q.answer === null) return { status: "blank", marks: 0 };
    // Decimals such as 0.1 + 0.2 are not exact in a computer, so allow a tiny gap.
    const slack = 1e-9 * Math.max(Math.abs(q.answer), Math.abs(given));
    return Math.abs(given - q.answer) <= q.tolerance + slack ? right : wrong;
  }
  // Two options of one question can both be accepted after a correction.
  if (q.type === "single") return q.correct.includes(response[0]!) ? right : wrong;
  const chosen = new Set(response);
  const hits = q.correct.filter((c) => chosen.has(c)).length;
  if (hits !== chosen.size) return wrong;
  if (hits === q.correct.length) return right;
  return s.partial ? { status: "partial", marks: Math.min(hits, s.correct) } : wrong;
}

export function markPaper(sections: KeySection[], answers: Map<string, string[]>) {
  const marked: Record<string, Marked> = {};
  let score = 0;
  let maxScore = 0;
  const chapters = new Map<string, ChapterMarks>();
  for (const s of sections) {
    const active = s.questions.filter((q) => q.rule !== "cancel").length;
    const limit = s.maxAnswers ?? active;
    const most = Math.min(limit, active) * s.correct;
    let sum = 0;
    let counted = 0;
    for (const q of s.questions) {
      const response = answers.get(q.id) ?? [];
      if (q.rule === "cancel") {
        marked[q.id] = { status: "cancelled", marks: 0 };
        continue;
      }
      if (q.rule === "everyone") {
        marked[q.id] = { status: "given", marks: s.correct };
        sum += s.correct;
        continue;
      }
      // Past the limit, extra answers do not count. The exam screen also blocks them.
      const result = counted < limit ? markOne(q, s, response) : ({ status: "blank", marks: 0 } as const);
      if (result.status !== "blank") counted++;
      marked[q.id] = result;
      sum += result.marks;
      const key = `${q.subject}|${q.chapter}`;
      const c = chapters.get(key) ?? { subject: q.subject, chapter: q.chapter, right: 0, wrong: 0, blank: 0 };
      if (result.status === "correct") c.right++;
      else if (result.status === "blank") c.blank++;
      else c.wrong++;
      chapters.set(key, c);
    }
    // Marks given to everyone must not lift "answer any 5" sections above their total.
    score += Math.min(sum, most);
    maxScore += most;
  }
  return { marked, score: tidy(score), maxScore: tidy(maxScore), breakdown: [...chapters.values()] };
}
