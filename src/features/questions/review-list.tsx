"use client";

import { useState, useTransition } from "react";
import { review } from "@/app/questions/actions";
import { QuestionView } from "@/components/question-view";
import type { ActionState } from "@/lib/action";
import { basePath, difficultyName, sourceName, typeName, type Area } from "./labels";
import type { QuestionRow } from "./service";

export function ReviewList({ area, rows, single }: { area: Area; rows: QuestionRow[]; single?: boolean }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const seen = (r: QuestionRow) => ({ questionId: r.id, versionId: r.versionId, revision: r.revision });
  const send = (list: QuestionRow[], decision: "approve" | "send_back", note = "") =>
    start(async () => {
      setState(await review(area, list.map(seen), decision, note));
      setChosen([]);
    });
  const picked = rows.filter((r) => chosen.includes(r.id));
  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {state.error && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{state.error}</p>}
        {state.ok && <p className="rounded-md bg-tint px-3 py-2 text-brand-dark">{state.ok}</p>}
      </div>
      <ul className="space-y-4">
        {rows.map((r) => (
          <li key={r.id} className="card space-y-4">
            {!single && (
              <p className="text-sm text-soft">
                {r.level}, {r.chapter}{r.topic && `, ${r.topic}`}. {typeName[r.type]}, {difficultyName[r.difficulty].toLowerCase()}. By {r.authorName}. {sourceName[r.sourceType]}{r.sourceDetail && `: ${r.sourceDetail}`}.
              </p>
            )}
            {!single && <QuestionView q={{ ...r, explanation: r.explanation.en ?? "" }} />}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line pt-3">
              {!single && (
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={chosen.includes(r.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />Correct and ready</label>
              )}
              {single && <button className="btn" disabled={pending} onClick={() => send([r], "approve")}>Approve</button>}
              {!single && <a className="link" href={`${basePath[area]}/${r.id}/edit`}>Edit</a>}
              <details className="grow">
                <summary className="font-medium">Send back</summary>
                <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); send([r], "send_back", String(new FormData(e.currentTarget).get("note"))); }}>
                  <label className="grow"><span className="label">What needs to change?</span><input className="input" name="note" required maxLength={1000} /></label>
                  <button className="btn-quiet" disabled={pending}>Send back</button>
                </form>
              </details>
            </div>
          </li>
        ))}
      </ul>
      {!single && rows.length > 0 && (
        <div className="sticky bottom-0 -mx-4 border-t border-line bg-white px-4 py-3">
          <button className="btn" disabled={pending || !picked.length} onClick={() => send(picked, "approve")}>{pending ? "Please wait…" : picked.length ? `Approve ${picked.length}` : "Tick questions to approve them"}</button>
        </div>
      )}
    </div>
  );
}
