import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { withPlatform } from "@/db/platform";
import { answerKeys, chapters, examChapters, exams, media, plans, questions, questionTexts, questionVersions, tenants, topics } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { UserError } from "@/lib/errors";
import { fingerprintOf, imagesIn, type difficulties, type QuestionInput } from "./input";
import { inBank, requireSubject, type Bank, type Scope } from "./scope";

export const PAGE_SIZE = 20;
const GONE = "This question no longer exists.";
const CHANGED = "Someone changed this question after you opened it. Reload the page to see the latest version.";

/** Checks everything a form could get wrong about places and pictures. */
async function checkLinks(bank: Bank, inputs: QuestionInput[]) {
  for (const id of new Set(inputs.map((q) => q.subjectId))) requireSubject(bank, id);
  const known = await bank.tx.select({ id: chapters.id, subjectId: chapters.subjectId }).from(chapters).where(inArray(chapters.id, [...new Set(inputs.map((q) => q.chapterId))]));
  const topicIds = [...new Set(inputs.flatMap((q) => q.topicId ?? []))];
  const knownTopics = topicIds.length ? await bank.tx.select().from(topics).where(inArray(topics.id, topicIds)) : [];
  for (const q of inputs) {
    if (!known.some((c) => c.id === q.chapterId && c.subjectId === q.subjectId)) throw new UserError("Choose a chapter from this subject.");
    if (q.topicId && !knownTopics.some((t) => t.id === q.topicId && t.chapterId === q.chapterId)) throw new UserError("Choose a topic from this chapter.");
  }
  const images = imagesIn(...inputs.flatMap((q) => [q.stem, q.explanation, ...q.options.map((o) => o.text)]));
  if (images.length) {
    const found = await bank.tx.select({ id: media.id }).from(media).where(and(inArray(media.id, images), bank.own(media.tenantId)));
    if (found.length !== images.length) throw new UserError("A picture in this question is missing. Remove it and add it again.");
  }
}

const details = (bank: Bank, q: QuestionInput) => ({
  subjectId: q.subjectId, chapterId: q.chapterId, topicId: q.topicId, difficulty: q.difficulty, sourceType: q.sourceType, sourceDetail: q.sourceDetail,
  rightsConfirmedBy: q.rightsConfirmed ? bank.personName : null, fingerprint: fingerprintOf(q),
});
const textRow = (bank: Bank, versionId: string, q: QuestionInput) => ({ versionId, tenantId: bank.tenantId, stem: q.stem, options: q.options });
const keyRow = (bank: Bank, versionId: string, q: QuestionInput) => ({
  versionId, tenantId: bank.tenantId, correctOptions: q.correct, numericAnswer: q.numericAnswer, tolerance: q.tolerance, explanation: (q.explanation ? { en: q.explanation } : {}) as Record<string, string>,
});
const requireRights = (q: QuestionInput) => {
  if (!q.rightsConfirmed) throw new UserError("Confirm that you have the right to use this question before sending it for review.");
};

/** Used by the editor and by import. Nothing created here can reach a test before review. */
export async function insertQuestions(bank: Bank, inputs: QuestionInput[], submit: boolean) {
  if (submit) inputs.forEach(requireRights);
  await checkLinks(bank, inputs);
  const rows = inputs.map((q) => ({ q, id: randomUUID(), versionId: randomUUID() }));
  await bank.tx.insert(questions).values(rows.map(({ q, id }) => ({ id, tenantId: bank.tenantId, createdBy: bank.personId, ...details(bank, q) })));
  await bank.tx.insert(questionVersions).values(
    rows.map(({ q, id, versionId }) => ({ id: versionId, tenantId: bank.tenantId, questionId: id, number: 1, type: q.type, status: submit ? ("in_review" as const) : ("draft" as const), authorId: bank.personId, authorName: bank.personName })),
  );
  await bank.tx.insert(questionTexts).values(rows.map(({ q, versionId }) => textRow(bank, versionId, q)));
  await bank.tx.insert(answerKeys).values(rows.map(({ q, versionId }) => keyRow(bank, versionId, q)));
  await bank.tx.update(questions).set({ latestVersionId: sql`(select v.id from question_versions v where v.question_id = questions.id)` }).where(inArray(questions.id, rows.map((r) => r.id)));
  return rows.map((r) => r.id);
}

export const createQuestion = (scope: Scope, input: QuestionInput, submit: boolean) =>
  inBank(scope, async (bank) => {
    const [id] = await insertQuestions(bank, [input], submit);
    await bank.log("question.created", { subject: input.subjectId });
    return id!;
  });

/** Locks the question and its newest version, and checks both the bank and the subject. */
async function lockQuestion(bank: Bank, id: string) {
  const [question] = await bank.tx.select().from(questions).where(and(eq(questions.id, id), bank.own(questions.tenantId))).for("update");
  if (!question) throw new UserError(GONE);
  requireSubject(bank, question.subjectId);
  const [latest] = await bank.tx.select().from(questionVersions).where(eq(questionVersions.id, question.latestVersionId!)).for("update");
  return { question, latest: latest! };
}

/** An approved version stays in use, unchanged, until its replacement is approved. */
export const updateQuestion = (scope: Scope, id: string, seen: { versionId: string; revision: number }, input: QuestionInput, submit: boolean) =>
  inBank(scope, async (bank) => {
    const { question, latest } = await lockQuestion(bank, id);
    if (latest.id !== seen.versionId || latest.revision !== seen.revision) throw new UserError(CHANGED);
    if (submit) requireRights(input);
    if (question.liveVersionId && !input.rightsConfirmed) throw new UserError("This question is in use, so the right to use it must stay confirmed. Archive it if you cannot confirm that.");
    await checkLinks(bank, [input]);
    const status = submit ? ("in_review" as const) : ("draft" as const);
    let versionId = latest.id;
    if (latest.status === "approved") {
      versionId = randomUUID();
      await bank.tx.insert(questionVersions).values({ id: versionId, tenantId: bank.tenantId, questionId: id, number: latest.number + 1, type: input.type, status, authorId: bank.personId, authorName: bank.personName });
      await bank.tx.insert(questionTexts).values(textRow(bank, versionId, input));
      await bank.tx.insert(answerKeys).values(keyRow(bank, versionId, input));
    } else {
      await bank.tx.update(questionTexts).set(textRow(bank, versionId, input)).where(eq(questionTexts.versionId, versionId));
      await bank.tx.update(answerKeys).set(keyRow(bank, versionId, input)).where(eq(answerKeys.versionId, versionId));
      await bank.tx
        .update(questionVersions)
        .set({ type: input.type, status, revision: latest.revision + 1, authorId: bank.personId, authorName: bank.personName, updatedAt: new Date() })
        .where(eq(questionVersions.id, versionId));
    }
    await bank.tx.update(questions).set({ ...details(bank, input), latestVersionId: versionId }).where(eq(questions.id, id));
    await bank.log("question.changed", { subject: input.subjectId });
  });

export type Seen = { questionId: string; versionId: string; revision: number };

/** Applies to all or none. Fails if any question changed since the reviewer saw it. */
export const reviewQuestions = (scope: Scope, items: Seen[], decision: "approve" | "send_back", note = "") =>
  inBank(scope, async (bank) => {
    if (!items.length) throw new UserError("Choose at least one question.");
    if (decision === "send_back" && !note.trim()) throw new UserError("Say what needs to change.");
    // A fixed order means two reviewers cannot block each other.
    for (const item of [...items].sort((a, b) => a.questionId.localeCompare(b.questionId))) {
      const { question, latest } = await lockQuestion(bank, item.questionId);
      if (latest.id !== item.versionId || latest.revision !== item.revision || latest.status !== "in_review") throw new UserError(CHANGED);
      if (decision === "approve" && !question.rightsConfirmedBy) throw new UserError("Nobody has confirmed the right to use this question.");
      await bank.tx
        .update(questionVersions)
        .set({ status: decision === "approve" ? "approved" : "changes_requested", reviewerName: bank.personName, reviewNote: decision === "approve" ? null : note.trim().slice(0, 1000), updatedAt: new Date() })
        .where(eq(questionVersions.id, latest.id));
      if (decision === "approve") await bank.tx.update(questions).set({ liveVersionId: latest.id }).where(eq(questions.id, question.id));
    }
    await bank.log(decision === "approve" ? "question.approved" : "question.sent_back", { count: items.length });
  });

export const setArchived = (scope: Scope, id: string, archived: boolean) =>
  inBank(scope, async (bank) => {
    await lockQuestion(bank, id);
    await bank.tx.update(questions).set({ archived }).where(eq(questions.id, id));
    await bank.log(archived ? "question.archived" : "question.restored");
  });

export const deleteQuestion = (scope: Scope, id: string) =>
  inBank(scope, async (bank) => {
    const { question } = await lockQuestion(bank, id);
    if (question.liveVersionId) throw new UserError("An approved question can only be archived, because tests may use it.");
    await bank.tx.delete(questions).where(eq(questions.id, id));
    await bank.log("question.deleted");
  });

export type StatusFilter = "approved" | "in_review" | "draft" | "changes_requested" | "archived";
export type Filter = { type?: "single" | "multiple" | "numerical"; bank: "own" | "shared"; subjectId?: string; chapterId?: string; topicId?: string; difficulty?: (typeof difficulties)[number]; status?: StatusFilter; search?: string; page?: number };

const columns = {
  id: questions.id, subjectId: questions.subjectId, chapterId: questions.chapterId, topicId: questions.topicId, difficulty: questions.difficulty,
  sourceType: questions.sourceType, sourceDetail: questions.sourceDetail, rightsConfirmedBy: questions.rightsConfirmedBy, archived: questions.archived, liveVersionId: questions.liveVersionId,
  chapter: chapters.name, level: chapters.level, topic: topics.name,
  versionId: questionVersions.id, revision: questionVersions.revision, number: questionVersions.number, type: questionVersions.type, status: questionVersions.status,
  authorName: questionVersions.authorName, reviewerName: questionVersions.reviewerName, reviewNote: questionVersions.reviewNote,
  stem: questionTexts.stem, options: questionTexts.options, correct: answerKeys.correctOptions, numericAnswer: answerKeys.numericAnswer, tolerance: answerKeys.tolerance, explanation: answerKeys.explanation,
};

function selectQuestions(bank: Bank, version: typeof questions.liveVersionId | typeof questions.latestVersionId) {
  return bank.tx
    .select(columns)
    .from(questions)
    .innerJoin(chapters, eq(chapters.id, questions.chapterId))
    .leftJoin(topics, eq(topics.id, questions.topicId))
    .innerJoin(questionVersions, eq(questionVersions.id, version))
    .innerJoin(questionTexts, and(eq(questionTexts.versionId, questionVersions.id), eq(questionTexts.lang, "en")))
    .innerJoin(answerKeys, eq(answerKeys.versionId, questionVersions.id))
    .$dynamic();
}
export type QuestionRow = Awaited<ReturnType<typeof selectQuestions>>[number];

/** Questions a test may use now: approved, not archived, and in a subject this person may use. */
export async function usableQuestions(bank: Bank, where: SQL | undefined): Promise<QuestionRow[]> {
  if (!bank.subjects.length) return [];
  return selectQuestions(bank, questions.liveVersionId).where(and(eq(questions.archived, false), inArray(questions.subjectId, bank.subjects.map((s) => s.id)), where));
}

/** Exact versions, for a test that already uses them. */
export async function questionVersionsById(bank: Bank, versionIds: string[]) {
  if (!versionIds.length) return [];
  return bank.tx.select(columns).from(questionVersions)
    .innerJoin(questions, eq(questions.id, questionVersions.questionId))
    .innerJoin(chapters, eq(chapters.id, questions.chapterId))
    .leftJoin(topics, eq(topics.id, questions.topicId))
    .innerJoin(questionTexts, and(eq(questionTexts.versionId, questionVersions.id), eq(questionTexts.lang, "en")))
    .innerJoin(answerKeys, eq(answerKeys.versionId, questionVersions.id))
    .where(inArray(questionVersions.id, versionIds));
}

export const listQuestions = (scope: Scope, f: Filter) =>
  inBank(scope, async (bank) => {
    const ids = bank.subjects.map((s) => s.id);
    if (f.subjectId) requireSubject(bank, f.subjectId);
    if (!ids.length) return { rows: [] as QuestionRow[], total: 0 };
    // Approved questions show the version in use, even while a newer draft exists.
    const live = f.bank === "shared" || f.status === "approved";
    const version = live ? questions.liveVersionId : questions.latestVersionId;
    const term = f.search?.trim().replace(/[\\%_]/g, "\\$&");
    const where = and(
      f.bank === "shared" ? isNull(questions.tenantId) : bank.own(questions.tenantId),
      f.subjectId ? eq(questions.subjectId, f.subjectId) : inArray(questions.subjectId, ids),
      f.chapterId ? eq(questions.chapterId, f.chapterId) : undefined,
      f.topicId ? eq(questions.topicId, f.topicId) : undefined,
      f.difficulty ? eq(questions.difficulty, f.difficulty) : undefined,
      f.type ? eq(questionVersions.type, f.type) : undefined,
      eq(questions.archived, f.status === "archived"),
      live ? isNotNull(questions.liveVersionId) : f.status && f.status !== "archived" ? eq(questionVersions.status, f.status) : undefined,
      term ? ilike(questionTexts.stem, `%${term}%`) : undefined,
    );
    const rows = await selectQuestions(bank, version)
      .where(where)
      .orderBy(f.status === "in_review" ? asc(questionVersions.updatedAt) : desc(questions.createdAt), asc(questions.id))
      .limit(PAGE_SIZE)
      .offset(((f.page ?? 1) - 1) * PAGE_SIZE);
    const [total] = await bank.tx.select({ n: count() }).from(questions).innerJoin(questionVersions, eq(questionVersions.id, version)).innerJoin(questionTexts, and(eq(questionTexts.versionId, questionVersions.id), eq(questionTexts.lang, "en"))).where(where);
    return { rows, total: total!.n };
  });

/** `editable` is false for a shared question opened by a college. */
export const getQuestion = (scope: Scope, id: string) =>
  inBank(scope, async (bank) => {
    const allowed = (row?: QuestionRow) => (row && bank.subjects.some((s) => s.id === row.subjectId) ? row : undefined);
    const own = allowed((await selectQuestions(bank, questions.latestVersionId).where(and(eq(questions.id, id), bank.own(questions.tenantId))))[0]);
    if (own) {
      const history = await bank.tx
        .select({ number: questionVersions.number, status: questionVersions.status, authorName: questionVersions.authorName, reviewerName: questionVersions.reviewerName, updatedAt: questionVersions.updatedAt })
        .from(questionVersions).where(eq(questionVersions.questionId, id)).orderBy(desc(questionVersions.number));
      return { question: own, history, editable: true };
    }
    const shared = allowed((await selectQuestions(bank, questions.liveVersionId).where(and(eq(questions.id, id), isNull(questions.tenantId))))[0]);
    return shared && { question: shared, history: [], editable: false };
  });

export type Chapter = { id: string; name: string; level: "I PU" | "II PU"; exams: string[]; topics: { id: string; name: string }[] };
async function chaptersOf(bank: Bank, subjectId: string): Promise<Chapter[]> {
  const list = await bank.tx.select().from(chapters).where(eq(chapters.subjectId, subjectId)).orderBy(asc(chapters.level), asc(chapters.position), asc(chapters.name));
  if (!list.length) return [];
  const ids = list.map((c) => c.id);
  const allTopics = await bank.tx.select().from(topics).where(inArray(topics.chapterId, ids)).orderBy(asc(topics.position), asc(topics.name));
  const links = await bank.tx.select({ chapterId: examChapters.chapterId, name: exams.name }).from(examChapters).innerJoin(exams, eq(exams.id, examChapters.examId)).where(inArray(examChapters.chapterId, ids)).orderBy(asc(exams.name));
  return list.map((c) => ({
    id: c.id, name: c.name, level: c.level,
    exams: links.filter((l) => l.chapterId === c.id).map((l) => l.name),
    topics: allTopics.filter((t) => t.chapterId === c.id).map(({ id, name }) => ({ id, name })),
  }));
}

/** Subjects this person may use, each with its chapters. Fills the editor's lists. */
export const getSyllabus = (scope: Scope) =>
  inBank(scope, async (bank) => {
    const result = [];
    for (const s of bank.subjects) result.push({ ...s, chapters: await chaptersOf(bank, s.id) });
    return result;
  });
export type Syllabus = Awaited<ReturnType<typeof getSyllabus>>;

/** How many questions each chapter has, so gaps are easy to see. */
export const getCoverage = (scope: Scope) =>
  inBank(scope, async (bank) => {
    const rows = await bank.tx
      .select({
        chapterId: questions.chapterId,
        approved: sql<number>`count(*) filter (where ${bank.own(questions.tenantId)} and ${questions.liveVersionId} is not null)::int`,
        waiting: sql<number>`count(*) filter (where ${bank.own(questions.tenantId)} and ${questionVersions.status} = 'in_review')::int`,
        unfinished: sql<number>`count(*) filter (where ${bank.own(questions.tenantId)} and ${questionVersions.status} in ('draft', 'changes_requested'))::int`,
        shared: sql<number>`count(*) filter (where ${questions.tenantId} is null)::int`,
      })
      .from(questions)
      .leftJoin(questionVersions, eq(questionVersions.id, questions.latestVersionId))
      .where(eq(questions.archived, false))
      .groupBy(questions.chapterId);
    return new Map(rows.map((r) => [r.chapterId, r]));
  });

/** False when the college's plan leaves the shared bank out. */
export const hasSharedBank = (scope: Scope) =>
  inBank(scope, async (bank) => {
    if (!bank.tenantId) return false;
    const [row] = await bank.tx.select({ on: plans.sharedBank }).from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).where(eq(tenants.id, bank.tenantId));
    return row!.on;
  });

export const countWaiting = async (scope: Scope) => (await listQuestions(scope, { bank: "own", status: "in_review" })).total;

export const findRepeats = (scope: Scope, prints: string[]) =>
  inBank(scope, async (bank) => {
    if (!prints.length) return new Set<string>();
    const rows = await bank.tx.select({ f: questions.fingerprint }).from(questions).where(and(bank.own(questions.tenantId), inArray(questions.fingerprint, prints)));
    return new Set(rows.map((r) => r.f));
  });

const MAX_IMAGE = 1024 * 1024;
/** Trusts the file's first bytes, never its name. SVG is refused because it can carry scripts. */
export function imageType(b: Buffer) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
}

export async function saveImage(scope: Scope, file: File): Promise<string> {
  if (file.size > MAX_IMAGE) throw new UserError("The picture is larger than 1 MB. Make it smaller and try again.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType = imageType(bytes);
  if (!contentType) throw new UserError("Use a PNG, JPEG or WebP picture.");
  return inBank(scope, async (bank) => {
    const [row] = await bank.tx.insert(media).values({ tenantId: bank.tenantId, contentType, bytes, createdBy: bank.personId }).returning({ id: media.id });
    return row!.id;
  });
}

/** Database rules decide what is visible: the college's own pictures and, if the plan allows, shared ones. */
export async function readImage(viewer: { tenantId: string } | "platform", id: string) {
  const [row] = viewer === "platform" ? await withPlatform((tx) => tx.select().from(media).where(eq(media.id, id))) : await withTenant(viewer.tenantId, (tx) => tx.select().from(media).where(eq(media.id, id)));
  return row;
}
