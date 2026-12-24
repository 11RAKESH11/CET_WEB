import Link from "next/link";
import { notFound } from "next/navigation";
import { scopeFor } from "@/features/questions/current-scope";
import { Editor } from "@/features/questions/editor";
import { basePath, sourceName, type Area } from "@/features/questions/labels";
import type { Scope } from "@/features/questions/scope";
import { getSyllabus } from "@/features/questions/service";
import { isId } from "@/lib/action";
import { MAX_DRAFTS } from "./ai";
import { BatchList, DiscardButton, Waiting } from "./batch-list";
import { getBatch, listBatches } from "./batches";
import { getAllowance, getSpending } from "./budget";
import { DraftForm, PaperForm } from "./forms";
import { AddTabs } from "./tabs";

const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const NoSubjects = () => <p className="card">You are not teaching a subject this year. Your college admin assigns subjects.</p>;

async function Unfinished({ area, scope }: { area: Area; scope: Scope }) {
  const batches = await listBatches(scope);
  if (!batches.length) return null;
  return (
    <section className="space-y-2">
      <h2>Not finished yet</h2>
      <ul className="card divide-y divide-line py-1!">
        {batches.map((b) => (
          <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-x-6 py-3">
            <span className="min-w-0 wrap-anywhere"><Link className="link" href={`${basePath[area]}/batch/${b.id}`}>{b.title}</Link> <span className="text-sm text-soft">{time.format(b.createdAt)}</span></span>
            <span className="text-soft">{b.status === "ready" ? (b.count === 1 ? "1 question" : `${b.count} questions`) : b.status === "working" ? "Being written" : "Did not work"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export async function PaperPage({ area }: { area: Area }) {
  const scope = await scopeFor(area);
  const syllabus = await getSyllabus(scope);
  return <><h1>Import a Word or PDF paper</h1><AddTabs area={area} here="paper" />{syllabus.length ? <><PaperForm area={area} syllabus={syllabus} /><Unfinished area={area} scope={scope} /></> : <NoSubjects />}</>;
}

const dollars = (n: number) => `$${n.toFixed(2)}`;

export async function DraftPage({ area }: { area: Area }) {
  const scope = await scopeFor(area);
  const [syllabus, allowance] = await Promise.all([getSyllabus(scope), getAllowance(scope)]);
  const spending = area === "platform" ? await getSpending() : [];
  const left = allowance.limit === undefined ? MAX_DRAFTS : Math.max(0, allowance.limit - allowance.used);
  return (
    <>
      <h1>Draft questions with AI</h1>
      <AddTabs area={area} here="ai" />
      {!syllabus.length ? <NoSubjects /> : !allowance.on ? (
        <p className="card">{area === "platform" ? "AI drafting is off. To turn it on, connect an AI account and set AI_MONTHLY_BUDGET_USD on the server. The README explains how." : "AI drafting is not turned on yet. Ask your platform admin."}</p>
      ) : (
        <>
          <p>AI can write a wrong answer that sounds right. Solve every question yourself before you send it for review.{allowance.limit !== undefined && ` Your college has used ${allowance.used} of its ${allowance.limit} AI questions this month.`}</p>
          {left ? <DraftForm area={area} syllabus={syllabus} most={Math.min(MAX_DRAFTS, left)} /> : <p className="card">There are no AI questions left this month. The count starts again on the 1st.</p>}
        </>
      )}
      <Unfinished area={area} scope={scope} />
      {area === "platform" && allowance.on && (
        <section className="space-y-2">
          <h2>AI spending this month</h2>
          <p>{dollars(allowance.spent)} of {dollars(allowance.budget)}. This is worked out from Claude&apos;s list prices, so compare it with your bill. A run in progress counts at the most it could cost.</p>
          {spending.length > 0 && <ul className="card divide-y divide-line py-1!">{spending.map((s) => <li key={s.college} className="flex justify-between gap-6 py-2"><span>{s.college}</span><span>{s.used === 1 ? "1 question" : `${s.used} questions`}, {dollars(s.spent)}</span></li>)}</ul>}
        </section>
      )}
    </>
  );
}

export async function BatchPage({ area, params }: { area: Area; params: Promise<{ id: string }> }) {
  const scope = await scopeFor(area);
  const { id } = await params;
  const batch = isId(id) ? await getBatch(scope, id) : undefined;
  if (!batch) notFound();
  const subject = (await getSyllabus(scope)).find((s) => s.id === batch.subjectId);
  if (!subject) notFound();
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="wrap-anywhere">{batch.title}</h1><p className="text-soft">{subject.name}. {sourceName[batch.sourceType]}{batch.sourceDetail && `: ${batch.sourceDetail}`}.</p></div>
        {batch.status === "ready" && <DiscardButton area={area} batchId={batch.id} label="Remove all" />}
      </div>
      {batch.status === "working" && <Waiting />}
      {batch.status === "failed" && <section className="card space-y-3"><p>{batch.message}</p><div className="flex flex-wrap gap-3"><Link className="btn" href={`${basePath[area]}/upload/ai`}>Try again</Link><DiscardButton area={area} batchId={batch.id} label="Remove" /></div></section>}
      {batch.status === "ready" && <>
        <p>{batch.kind === "ai" ? "Solve each question yourself before you send it." : batch.kind === "pdf" ? "Compare each question with the paper, above all its equations." : "Compare each question with the paper."} Only you can see these until you send them for review.</p>
        <BatchList area={area} batchId={batch.id} items={batch.items} chapters={subject.chapters} />
      </>}
    </>
  );
}

export async function ItemPage({ area, params }: { area: Area; params: Promise<{ id: string; item: string }> }) {
  const scope = await scopeFor(area);
  const { id, item: itemId } = await params;
  const batch = isId(id) ? await getBatch(scope, id) : undefined;
  const item = batch?.status === "ready" ? batch.items.find((i) => i.id === itemId) : undefined;
  const syllabus = await getSyllabus(scope);
  if (!batch || !item || !syllabus.some((s) => s.id === batch.subjectId)) notFound();
  const { chapterId, topicId, difficulty, type, stem, options, correct, numericAnswer, tolerance, explanation } = item;
  return (
    <>
      <h1>Edit question {batch.items.indexOf(item) + 1}</h1>
      {item.notes.length > 0 && <div className="rounded-md bg-bad-tint px-3 py-2 text-bad"><ul>{item.notes.map((n) => <li key={n}>{n}</li>)}</ul></div>}
      <Editor area={area} syllabus={syllabus} waiting={{ batchId: batch.id, itemId: item.id, form: { subjectId: batch.subjectId, chapterId, topicId, difficulty, type, stem, options, correct, numericAnswer, tolerance, explanation, sourceType: batch.sourceType, sourceDetail: batch.sourceDetail, rightsConfirmed: false } }} />
    </>
  );
}
