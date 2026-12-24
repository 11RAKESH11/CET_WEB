import { typeName } from "@/features/questions/labels";

export const modeName = { practice: "Practice", strict: "Strict" } as const;
type Rules = { correct: number; wrong: number; partial: boolean; maxAnswers: number | null };

export const minutes = (n: number) => (n < 60 || n % 60 ? `${n} minutes` : n === 60 ? "1 hour" : `${n / 60} hours`);
export function rulesText(s: Rules) {
  const parts = [`+${s.correct} for a correct answer`, s.wrong ? `−${s.wrong} for a wrong one` : "nothing taken away for a wrong one"];
  return `${parts.join(", ")}.${s.partial ? " Part marks for some of the right options." : ""}${s.maxAnswers ? ` Answer at most ${s.maxAnswers}.` : ""}`;
}
export const kindText = (type: keyof typeof typeName | null, subject?: string) => [subject ?? "Any subject", type ? typeName[type].toLowerCase() : "any type"].join(", ");
export const spent = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);
