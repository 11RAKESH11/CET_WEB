import type { Option } from "@/db/schema";
import { Content } from "./content";

type Shown = { type: string; stem: string; options: Option[]; correct: string[]; numericAnswer: number | null; tolerance: number; explanation: string };

/** For staff only: shows the answer. */
export function QuestionView({ q }: { q: Shown }) {
  return (
    <div className="space-y-3">
      <Content text={q.stem} />
      {q.type === "numerical" ? (
        <p>Answer: <strong>{q.numericAnswer}</strong>{q.tolerance > 0 && ` (accept ± ${q.tolerance})`}</p>
      ) : (
        <ol className="space-y-2">
          {q.options.map((o, i) => {
            const right = q.correct.includes(o.id);
            return (
              <li key={o.id} className="flex items-start gap-3">
                <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full border-2 border-brand text-sm font-semibold ${right ? "bg-brand text-white" : "text-brand"}`}>{String.fromCharCode(65 + i)}</span>
                <div className="min-w-0 pt-0.5"><Content text={o.text} />{right && <span className="sr-only">Correct answer</span>}</div>
              </li>
            );
          })}
        </ol>
      )}
      {q.explanation && <div className="border-t border-line pt-3"><p className="text-sm font-medium text-soft">Explanation</p><Content text={q.explanation} /></div>}
    </div>
  );
}
