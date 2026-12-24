import Link from "next/link";
import { notFound } from "next/navigation";
import { archive, remove } from "@/app/questions/actions";
import { ActionForm } from "@/components/form";
import { QuestionView } from "@/components/question-view";
import { isId } from "@/lib/action";
import { scopeFor } from "./current-scope";
import { Editor } from "./editor";
import { difficulties } from "./input";
import { basePath, difficultyName, sourceName, statusName, typeName, type Area } from "./labels";
import { ReviewList } from "./review-list";
import { countWaiting, getCoverage, getQuestion, getSyllabus, hasSharedBank, listQuestions, PAGE_SIZE, type QuestionRow, type StatusFilter } from "./service";
import { AddTabs } from "@/features/imports/tabs";
import { UploadQuestions } from "./upload";

// The college bank and the shared bank use the same pages. Only `area` differs.

export type Query = Promise<Record<string, string | string[] | undefined>>;
const statuses: Record<StatusFilter, string> = { ...statusName, archived: "Archived" };
const pick = <T extends string>(value: string, allowed: readonly T[]) => allowed.find((a) => a === value);
const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const NoSubjects = () => <p className="card">You are not teaching a subject this year, so there are no questions to show. Your college admin assigns subjects.</p>;

function Status({ q }: { q: QuestionRow }) {
  if (q.archived) return <span className="tag">Archived</span>;
  return <>
    <span className={q.status === "changes_requested" ? "tag-bad" : "tag"}>{statusName[q.status]}</span>
    {q.liveVersionId && q.liveVersionId !== q.versionId && <span className="tag">Earlier version in use</span>}
  </>;
}
const place = (q: QuestionRow) => `${q.level}, ${q.chapter}${q.topic ? `, ${q.topic}` : ""}. ${typeName[q.type]}, ${difficultyName[q.difficulty].toLowerCase()}.`;

export async function BankPage({ area, searchParams }: { area: Area; searchParams: Query }) {
  const scope = await scopeFor(area);
  const query = await searchParams;
  const one = (k: string) => (typeof query[k] === "string" ? query[k] : "");
  const syllabus = await getSyllabus(scope);
  const title = area === "platform" ? "Shared questions" : "Questions";
  if (!syllabus.length) return <><h1>{title}</h1><NoSubjects /></>;
  const base = basePath[area];
  const subject = syllabus.find((s) => s.id === one("subject")) ?? syllabus[0]!;
  const chapter = subject.chapters.find((c) => c.id === one("chapter"));
  const topic = chapter?.topics.find((t) => t.id === one("topic"));
  const difficulty = pick(one("difficulty"), difficulties);
  const status = pick(one("status"), Object.keys(statuses) as StatusFilter[]);
  const search = one("q").slice(0, 100);
  const page = Math.min(Math.max(Math.trunc(Number(one("page"))) || 1, 1), 10000);
  const [shared, waiting] = await Promise.all([hasSharedBank(scope), countWaiting(scope)]);
  const bank = shared && one("bank") === "shared" ? "shared" : "own";
  const link = (changes: Record<string, string>) =>
    `${base}?${new URLSearchParams(Object.entries({ bank: bank === "shared" ? "shared" : "", subject: subject.id, chapter: chapter?.id ?? "", topic: topic?.id ?? "", difficulty: difficulty ?? "", status: status ?? "", q: search, ...changes }).filter(([, v]) => v))}`;
  const filtering = !!(chapter || difficulty || (bank === "own" && status) || search);
  const list = filtering ? await listQuestions(scope, { bank, subjectId: subject.id, chapterId: chapter?.id, topicId: topic?.id, difficulty, status: bank === "own" ? status : undefined, search, page }) : undefined;
  const coverage = list ? undefined : await getCoverage(scope);
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  const tab = "rounded-md border border-line bg-white px-4 py-2 hover:border-brand aria-[current=true]:border-brand aria-[current=true]:bg-tint aria-[current=true]:font-medium";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{title}</h1>
        <div className="flex flex-wrap gap-3">
          {waiting > 0 && <Link href={`${base}/review`} className="btn-quiet">Review {waiting}</Link>}
          <Link href={`${base}/upload`} className="btn-quiet">Import or draft</Link>
          <Link href={`${base}/new?${new URLSearchParams({ subject: subject.id, chapter: chapter?.id ?? "" })}`} className="btn">Write a question</Link>
        </div>
      </div>
      {shared && (
        <nav aria-label="Question bank" className="flex flex-wrap gap-2">
          <Link className={tab} aria-current={bank === "own"} href={link({ bank: "", page: "" })}>Our questions</Link>
          <Link className={tab} aria-current={bank === "shared"} href={link({ bank: "shared", status: "", page: "" })}>Shared bank</Link>
        </nav>
      )}
      <form className="flex flex-wrap items-end gap-3" role="search">
        {bank === "shared" && <input type="hidden" name="bank" value="shared" />}
        <label><span className="label">Subject</span><select className="input" name="subject" defaultValue={subject.id}>{syllabus.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="min-w-0 max-w-full"><span className="label">Chapter</span>
          <select key={subject.id + chapter?.id} className="input sm:max-w-xs" name="chapter" defaultValue={chapter?.id ?? ""}><option value="">All chapters</option>
            {(["I PU", "II PU"] as const).map((l) => <optgroup key={l} label={l}>{subject.chapters.filter((c) => c.level === l).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
          </select>
        </label>
        {chapter && <label><span className="label">Topic</span><select key={chapter.id} className="input" name="topic" defaultValue={topic?.id ?? ""}><option value="">All topics</option>{chapter.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
        <label><span className="label">Difficulty</span><select className="input" name="difficulty" defaultValue={difficulty ?? ""}><option value="">Any</option>{difficulties.map((d) => <option key={d} value={d}>{difficultyName[d]}</option>)}</select></label>
        {bank === "own" && <label><span className="label">Status</span><select className="input" name="status" defaultValue={status ?? ""}><option value="">Any</option>{Object.entries(statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
        <label><span className="label">Words in the question</span><input className="input" type="search" name="q" defaultValue={search} /></label>
        <button className="btn-quiet">Show</button>
      </form>

      {coverage && (["I PU", "II PU"] as const).map((l) => (
        <section key={l} className="space-y-2">
          <h2>{subject.name}, {l}</h2>
          <ul className="card divide-y divide-line py-1!">
            {subject.chapters.filter((c) => c.level === l).map((c) => {
              const n = coverage.get(c.id);
              const ready = (bank === "own" ? n?.approved : n?.shared) ?? 0;
              return (
                <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2">
                  <span><Link href={link({ chapter: c.id })} className="link">{c.name}</Link> <span className="text-sm text-soft">{c.exams.join(", ")}</span></span>
                  <span className={ready ? "" : "text-soft"}>
                    {ready} approved{bank === "own" && !!n?.waiting && `, ${n.waiting} to review`}{bank === "own" && !!n?.unfinished && `, ${n.unfinished} unfinished`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {list && (
        <>
          <p className="text-soft">{list.total === 1 ? "1 question" : `${list.total} questions`}{chapter && ` in ${chapter.name}`}. <Link href={link({ chapter: "", topic: "", difficulty: "", status: "", q: "" })} className="link">Show all chapters</Link></p>
          <ul className="space-y-4">
            {list.rows.map((q) => (
              <li key={q.id} className="card space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm"><span className="mr-auto text-soft">{place(q)}</span>{bank === "own" && <Status q={q} />}<Link href={`${base}/${q.id}`} className="link py-1">Open</Link></div>
                <QuestionView q={{ ...q, explanation: "" }} />
              </li>
            ))}
          </ul>
          {pages > 1 && <nav aria-label="Pages" className="flex items-center gap-4">{page > 1 && <Link className="link" href={link({ page: String(page - 1) })}>Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link className="link" href={link({ page: String(page + 1) })}>Next</Link>}</nav>}
        </>
      )}
    </>
  );
}

export async function NewPage({ area, searchParams }: { area: Area; searchParams: Query }) {
  const syllabus = await getSyllabus(await scopeFor(area));
  const query = await searchParams;
  const subject = syllabus.find((s) => s.id === query.subject);
  const chapter = subject?.chapters.find((c) => c.id === query.chapter);
  return <><h1>Write a question</h1>{syllabus.length ? <Editor area={area} syllabus={syllabus} start={{ subjectId: subject?.id, chapterId: chapter?.id }} /> : <NoSubjects />}</>;
}

async function load(area: Area, params: Promise<{ id: string }>) {
  const scope = await scopeFor(area);
  const { id } = await params;
  const found = isId(id) ? await getQuestion(scope, id) : undefined;
  if (!found) notFound();
  return { scope, ...found };
}

export async function EditPage({ area, params }: { area: Area; params: Promise<{ id: string }> }) {
  const { scope, question: q, editable } = await load(area, params);
  if (!editable) notFound();
  return (
    <>
      <h1>Edit question</h1>
      {q.reviewNote && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{q.reviewerName} asked for changes: {q.reviewNote}</p>}
      <Editor
        area={area}
        syllabus={await getSyllabus(scope)}
        existing={{
          id: q.id, versionId: q.versionId, revision: q.revision, approved: !!q.liveVersionId,
          form: {
            subjectId: q.subjectId, chapterId: q.chapterId, topicId: q.topicId, difficulty: q.difficulty, type: q.type, stem: q.stem, options: q.options, correct: q.correct,
            numericAnswer: q.numericAnswer === null ? "" : String(q.numericAnswer), tolerance: String(q.tolerance), explanation: q.explanation.en ?? "", sourceType: q.sourceType, sourceDetail: q.sourceDetail, rightsConfirmed: !!q.rightsConfirmedBy,
          },
        }}
      />
    </>
  );
}

export async function QuestionPage({ area, params }: { area: Area; params: Promise<{ id: string }> }) {
  const { question: q, history, editable } = await load(area, params);
  const base = basePath[area];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Question</h1>
        {editable && !q.archived && <Link href={`${base}/${q.id}/edit`} className="btn-quiet">Edit</Link>}
      </div>
      <div className="flex flex-wrap items-center gap-2"><span className="mr-auto text-soft">{place(q)}</span>{editable ? <Status q={q} /> : <span className="tag">Shared bank</span>}</div>
      {q.status === "changes_requested" && <p className="rounded-md bg-bad-tint px-3 py-2 text-bad">{q.reviewerName} asked for changes: {q.reviewNote}</p>}
      <section className="card"><QuestionView q={{ ...q, explanation: q.explanation.en ?? "" }} /></section>
      {editable && q.status === "in_review" && !q.archived && <ReviewList area={area} rows={[q]} single />}
      {editable && (
        <>
          <section className="card space-y-2">
            <h2>Source and history</h2>
            <p>{sourceName[q.sourceType]}{q.sourceDetail && `: ${q.sourceDetail}`}. {q.rightsConfirmedBy ? `${q.rightsConfirmedBy} confirmed the right to use it.` : "Nobody has confirmed the right to use it yet."}</p>
            <ul>{history.map((h) => <li key={h.number}>Version {h.number}: {statusName[h.status].toLowerCase()}, written by {h.authorName}{h.reviewerName && `, reviewed by ${h.reviewerName}`}, {day.format(h.updatedAt)}</li>)}</ul>
          </section>
          <div className="flex flex-wrap gap-3">
            {q.liveVersionId ? (
              <ActionForm action={archive.bind(null, area)} submit={q.archived ? "Restore question" : "Archive question"} quiet><input type="hidden" name="id" value={q.id} /><input type="hidden" name="archived" value={q.archived ? "no" : "yes"} /></ActionForm>
            ) : (
              <ActionForm action={remove.bind(null, area)} submit="Delete question" quiet confirm="Delete this question? This cannot be undone."><input type="hidden" name="id" value={q.id} /></ActionForm>
            )}
          </div>
        </>
      )}
    </>
  );
}

export async function ReviewPage({ area }: { area: Area }) {
  const { rows, total } = await listQuestions(await scopeFor(area), { bank: "own", status: "in_review" });
  return (
    <>
      <div><h1>Review questions</h1><p className="text-soft">{total ? `${total} waiting, oldest first${total > rows.length ? `. This page shows ${rows.length}` : ""}. Check the answer as well as the text.` : "Nothing is waiting for review."}</p></div>
      <ReviewList area={area} rows={rows} />
      {!total && <Link href={basePath[area]} className="link">Back to questions</Link>}
    </>
  );
}

export async function UploadPage({ area }: { area: Area }) {
  const syllabus = await getSyllabus(await scopeFor(area));
  return <><h1>Upload questions from Excel</h1><AddTabs area={area} here="excel" />{syllabus.length ? <UploadQuestions area={area} subjects={syllabus.map(({ id, name }) => ({ id, name }))} /> : <NoSubjects />}</>;
}
