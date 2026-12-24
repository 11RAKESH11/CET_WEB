import type { Paper, PaperQuestion } from "@/db/schema";

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(list: T[], next: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// "All of the above" and "Both A and B" stop making sense when options move.
const fixed = /\b(all|none|any|both|neither|either)\s+(of\s+)?(the|these|above|\(?[a-f]\)?\b)|\b(above|below)\b/i;
const mustStay = (q: PaperQuestion) => q.options.some((o) => fixed.test(o.text));

/** The same seed always gives the same order, so a student sees the same paper after a restart. */
export function arrange(paper: Paper, seed: number): Paper["sections"] {
  const next = random(seed);
  return paper.sections.map((s) => {
    const list = paper.shuffleQuestions ? shuffle(s.questions, next) : s.questions;
    return { ...s, questions: list.map((q) => (paper.shuffleOptions && q.options.length && !mustStay(q) ? { ...q, options: shuffle(q.options, next) } : q)) };
  });
}
