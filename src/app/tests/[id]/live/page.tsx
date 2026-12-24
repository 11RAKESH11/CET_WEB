import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, Field, Select } from "@/components/form";
import { Refresh } from "@/components/report-parts";
import { TestNav } from "@/components/test-nav";
import { getLive } from "@/features/tests/results";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { extraTime } from "../../actions";

export const metadata: Metadata = { title: "Live" };

export default async function Live({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const { id } = await params;
  if (!isId(id)) notFound();
  const { test, manage, questions, sections, rows, now } = await getLive(actor, id).catch((e: unknown) => { if (e instanceof UserError) notFound(); throw e; });
  const strict = test.mode === "strict";
  const order = { in_progress: 0, none: 1, submitted: 2 };
  const list = [...rows].sort((a, b) => order[a.attempt?.status ?? "none"] - order[b.attempt?.status ?? "none"]);
  const n = (s?: string) => rows.filter((r) => r.attempt?.status === s).length;
  const hidden = <input type="hidden" name="testId" value={id} />;
  const inline = "flex flex-wrap items-end gap-3";
  return (
    <>
      <Refresh seconds={15} />
      <div><h1 className="wrap-anywhere">{test.title}</h1><p className="text-soft">Updates by itself every 15 seconds.</p></div>
      <TestNav id={id} here="live" manage={manage} />
      <dl className="card grid grid-cols-3 gap-4">{[["Taking it now", n("in_progress")], ["Finished", n("submitted")], ["Not started", n()]].map(([label, value]) => <div key={label}><dt className="text-sm text-soft">{label}</dt><dd className="text-2xl font-semibold tabular-nums">{value}</dd></div>)}</dl>
      {manage && n("in_progress") > 0 && (
        <details className="card"><summary className="font-semibold">Give extra time to a group</summary><div className="mt-4">
          <ActionForm action={extraTime} submit="Give extra time" className={inline}>{hidden}
            <Select label="Who" name="who" required={false}><option value="">Everyone taking it now</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            <Field label="Minutes" name="minutes" type="number" min={1} max={180} defaultValue={10} />
          </ActionForm></div></details>
      )}
      <ul className="card divide-y divide-line py-1!">
        {list.map(({ attempt: a, ...r }) => {
          const running = a?.status === "in_progress";
          // Pages report at least once a minute, so two minutes of silence means a lost connection or a closed page.
          const silent = running && now.getTime() - a.lastSeenAt.getTime() > 120_000;
          const reopen = a?.status === "submitted" && strict && !test.resultsReleasedAt;
          return (
            <li key={r.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                <span>{r.name} <span className="text-sm text-soft">{r.loginId}, {r.section}</span></span>
                <span className="tabular-nums">{!a ? <span className="text-soft">Not started</span> : running ? <>{a.answered} of {questions} answered, {Math.max(0, Math.ceil((a.deadlineAt.getTime() - now.getTime()) / 60_000))} min left</> : "Finished"}</span>
              </div>
              {silent && <p className="text-sm text-bad">No contact for {Math.floor((now.getTime() - a.lastSeenAt.getTime()) / 60_000)} minutes. The page may be closed or offline.</p>}
              {strict && !!a?.left && <p className="text-sm text-soft">Left the page {a.left === 1 ? "once" : `${a.left} times`}</p>}
              {manage && a && (running || reopen) && (
                <details><summary className="py-1 text-sm">{running ? "Give extra time" : "Reopen with extra time"}</summary><div className="mt-2">
                  <ActionForm action={extraTime} submit={running ? "Give extra time" : "Reopen"} quiet className={inline}>{hidden}<input type="hidden" name="attemptId" value={a.id} /><Field label="Minutes" name="minutes" type="number" min={1} max={180} defaultValue={10} /></ActionForm>
                </div></details>
              )}
            </li>
          );
        })}
        {!list.length && <li className="py-3">No students yet. Assign the test to a section first.</li>}
      </ul>
    </>
  );
}
