import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/errors";
import { withPlatform } from "@/db/platform";
import {
  attemptAnswers, attemptEvents, attempts, classes, enrolments, examTemplates, paperKeys, publishedPapers, questions, sections, teacherAssignments, testAssignments,
  testQuestions, tests, testSections, type KeySection, type Paper, type TemplateSection,
} from "@/db/schema";
import { currentYear } from "@/features/academics/service";
import { logPlatformAction } from "@/features/audit/service";
import { inBank, type Bank } from "@/features/questions/scope";
import { questionVersionsById, usableQuestions, type QuestionRow } from "@/features/questions/service";
import type { Actor, PlatformActor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";
import { finishExpired, markAttempt } from "./finish";

const MAX_QUESTIONS = 300;
const GONE = "This test no longer exists.";

const whole = (label: string, min: number, max: number) => z.coerce.number(`${label}: enter a number.`).int(`${label}: enter a whole number.`).min(min, `${label}: enter at least ${min}.`).max(max, `${label}: enter at most ${max}.`);
const marks = (label: string, min: number) => z.coerce.number(`${label}: enter a number.`).min(min, `${label}: enter at least ${min}.`).max(100, `${label}: enter at most 100.`);
const title = z.string().trim().min(2, "Give the test a name.").max(120, "The name can have at most 120 characters.");
const mode = z.enum(["practice", "strict"], "Choose practice or strict.");

export const settingsInput = z.object({
  title, mode, instructions: z.string().trim().max(3000, "Instructions can have at most 3000 characters."), durationMinutes: whole("Duration", 1, 600),
  shuffleQuestions: z.boolean(), shuffleOptions: z.boolean(),
  accessCode: z.string().trim().max(20, "The access code can have at most 20 characters.").refine((c) => !c || c.length >= 4, "The access code needs at least 4 characters."),
});
export const sectionInput = z.object({
  name: z.string().trim().min(1, "Name the section.").max(60, "Section names can have at most 60 characters."),
  subjectId: z.string().nullable(), type: z.enum(["single", "multiple", "numerical"]).nullable(), count: whole("Number of questions", 1, MAX_QUESTIONS),
  correct: marks("Marks for a correct answer", 0.25), wrong: marks("Marks taken away", 0), partial: z.boolean(), maxAnswers: whole("Answer limit", 1, MAX_QUESTIONS).nullable(),
});
export const newTestInput = z.object({ title, mode, templateId: z.uuid().nullable(), subjectId: z.string().nullable() });

export const inCollege = <T>(actor: Actor, run: (bank: Bank) => Promise<T>) => inBank({ area: "college", actor }, run);
const tenantOf = (bank: Bank) => bank.tenantId!;
const sectionRow = (s: TemplateSection) => ({ name: s.name, subjectId: s.subjectId, type: s.type, targetCount: s.count, correct: s.correct, wrong: s.wrong, partial: s.partial, maxAnswers: s.maxAnswers });

/** College admins manage every test. Teachers manage the tests they made. */
export async function loadTest(bank: Bank, actor: Actor, id: string, need?: "draft" | "published") {
  const [test] = await bank.tx.select().from(tests).where(and(eq(tests.id, id), actor.role === "teacher" ? eq(tests.createdBy, actor.userId) : undefined)).for("update");
  if (!test) throw new UserError(GONE);
  if (need === "draft" && test.status !== "draft") throw new UserError("This test is published, so its paper cannot change.");
  if (need === "published" && test.status !== "published") throw new UserError("Publish the test first.");
  return test;
}

export const listTemplates = (actor: Actor) => inCollege(actor, (bank) => bank.tx.select().from(examTemplates).orderBy(asc(examTemplates.name), desc(examTemplates.year)));

const taughtBy = (bank: Bank, actor: Actor) => bank.tx.select({ id: teacherAssignments.sectionId }).from(teacherAssignments).where(eq(teacherAssignments.teacherId, actor.userId));

/** Teachers can also read the results of tests somebody else gave to their sections, for those sections only. */
export async function viewTest(bank: Bank, actor: Actor, id: string) {
  const [test] = await bank.tx.select().from(tests).where(eq(tests.id, id));
  if (!test) throw new UserError(GONE);
  const manage = actor.role === "college_admin" || test.createdBy === actor.userId;
  const only = manage ? undefined : (await bank.tx.select({ id: testAssignments.sectionId }).from(testAssignments).where(and(eq(testAssignments.testId, id), inArray(testAssignments.sectionId, taughtBy(bank, actor))))).map((s) => s.id);
  if (only && !only.length) throw new UserError(GONE);
  if (test.status !== "published") throw new UserError("Publish the test first.");
  return { test, manage, only };
}

export const listTests = (actor: Actor) =>
  inCollege(actor, async (bank) =>
    bank.tx
      .select({
        id: tests.id, title: tests.title, mode: tests.mode, status: tests.status, authorName: tests.authorName, durationMinutes: tests.durationMinutes, createdAt: tests.createdAt,
        manage: actor.role === "college_admin" ? sql<boolean>`true` : sql<boolean>`${tests.createdBy} = ${actor.userId}`,
        questions: sql<number>`(select count(*)::int from test_questions q where q.test_id = tests.id)`,
        assigned: sql<number>`(select count(*)::int from test_assignments a where a.test_id = tests.id)`,
        open: sql<boolean>`exists (select 1 from test_assignments a where a.test_id = tests.id and now() between a.opens_at and a.closes_at)`,
      })
      .from(tests)
      .where(actor.role === "teacher" ? or(eq(tests.createdBy, actor.userId), inArray(tests.id, bank.tx.select({ id: testAssignments.testId }).from(testAssignments).where(inArray(testAssignments.sectionId, taughtBy(bank, actor))))) : undefined)
      .orderBy(desc(tests.createdAt))
      .limit(200),
  );

export const createTest = (actor: Actor, input: z.infer<typeof newTestInput>) =>
  inCollege(actor, async (bank) => {
    const [template] = input.templateId ? await bank.tx.select().from(examTemplates).where(eq(examTemplates.id, input.templateId)) : [];
    if (input.templateId && !template) throw new UserError("Choose a pattern from the list.");
    const subject = bank.subjects.find((s) => s.id === input.subjectId);
    const plan: TemplateSection[] = template?.sections ?? [{ name: subject?.name ?? "Section 1", subjectId: subject?.id ?? null, type: null, count: 20, correct: 1, wrong: 0, partial: false, maxAnswers: null }];
    const strict = input.mode === "strict";
    const [test] = await bank.tx.insert(tests).values({
      tenantId: tenantOf(bank), title: input.title, mode: input.mode, durationMinutes: template?.durationMinutes ?? 30, shuffleQuestions: strict, shuffleOptions: strict, createdBy: bank.personId, authorName: bank.personName,
    }).returning({ id: tests.id });
    await bank.tx.insert(testSections).values(plan.map((s, i) => ({ tenantId: tenantOf(bank), testId: test!.id, position: i + 1, ...sectionRow(s) })));
    await bank.log("test.created", { title: input.title });
    return test!.id;
  });

export type TestQuestionRow = { id: string; sectionId: string; question: QuestionRow | undefined };

async function questionsOf(bank: Bank, testId: string): Promise<TestQuestionRow[]> {
  const links = await bank.tx
    .select({ id: testQuestions.id, sectionId: testQuestions.sectionId, versionId: sql<string | null>`coalesce(${testQuestions.versionId}, case when ${questions.archived} then null else ${questions.liveVersionId} end)` })
    .from(testQuestions).leftJoin(questions, eq(questions.id, testQuestions.questionId)).where(eq(testQuestions.testId, testId)).orderBy(asc(testQuestions.position));
  const found = new Map((await questionVersionsById(bank, links.flatMap((l) => l.versionId ?? []))).map((q) => [q.versionId, q]));
  return links.map((l) => ({ id: l.id, sectionId: l.sectionId, question: l.versionId ? found.get(l.versionId) : undefined }));
}

const sectionsOf = (bank: Bank, testId: string) => bank.tx.select().from(testSections).where(eq(testSections.testId, testId)).orderBy(asc(testSections.position));

/** Sections this person may assign tests to: all for an admin, their own for a teacher. */
async function assignable(bank: Bank, actor: Actor) {
  const year = await currentYear(bank.tx);
  if (!year) return [];
  return bank.tx.select({ id: sections.id, name: sql<string>`${classes.name} || ' ' || ${sections.name}` }).from(sections).innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.yearId, year.id), actor.role === "teacher" ? inArray(sections.id, taughtBy(bank, actor)) : undefined)).orderBy(asc(classes.name), asc(sections.name));
}

export const getTest = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id);
    const assignments = await bank.tx
      .select({ id: testAssignments.id, sectionId: testAssignments.sectionId, name: sql<string>`${classes.name} || ' ' || ${sections.name}`, opensAt: testAssignments.opensAt, closesAt: testAssignments.closesAt })
      .from(testAssignments).innerJoin(sections, eq(sections.id, testAssignments.sectionId)).innerJoin(classes, eq(classes.id, sections.classId)).where(eq(testAssignments.testId, id)).orderBy(asc(testAssignments.opensAt), asc(classes.name), asc(sections.name));
    return { test, sections: await sectionsOf(bank, id), questions: await questionsOf(bank, id), assignments, assignable: await assignable(bank, actor), subjects: bank.subjects };
  });
export type TestDetail = Awaited<ReturnType<typeof getTest>>;

export const saveSettings = (actor: Actor, id: string, input: z.infer<typeof settingsInput>) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, id, "draft");
    await bank.tx.update(tests).set({ ...input, accessCode: input.mode === "strict" ? input.accessCode : "" }).where(eq(tests.id, id));
  });

export const saveSection = (actor: Actor, testId: string, sectionId: string | null, input: z.infer<typeof sectionInput>) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, testId, "draft");
    if (input.subjectId && !bank.subjects.some((s) => s.id === input.subjectId)) throw new UserError("Choose a subject from the list.");
    if (sectionId) {
      const wrongKind = (await questionsOf(bank, testId)).some((q) => q.sectionId === sectionId && q.question && ((input.type && q.question.type !== input.type) || (input.subjectId && q.question.subjectId !== input.subjectId)));
      if (wrongKind) throw new UserError("Some questions in this section have a different subject or type. Remove them first.");
      await bank.tx.update(testSections).set(sectionRow(input)).where(and(eq(testSections.id, sectionId), eq(testSections.testId, testId)));
      return;
    }
    const existing = await sectionsOf(bank, testId);
    if (existing.length >= 20) throw new UserError("A test can have at most 20 sections.");
    await bank.tx.insert(testSections).values({ tenantId: tenantOf(bank), testId, position: (existing.at(-1)?.position ?? 0) + 1, ...sectionRow(input) });
  });

export const removeSection = (actor: Actor, testId: string, sectionId: string) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, testId, "draft");
    if ((await sectionsOf(bank, testId)).length < 2) throw new UserError("A test needs at least one section.");
    await bank.tx.delete(testSections).where(and(eq(testSections.id, sectionId), eq(testSections.testId, testId)));
  });

async function addTo(bank: Bank, testId: string, sectionId: string, choose: (section: typeof testSections.$inferSelect, used: string[]) => Promise<QuestionRow[]>) {
  const section = (await sectionsOf(bank, testId)).find((s) => s.id === sectionId);
  if (!section) throw new UserError("This section no longer exists.");
  const used = (await bank.tx.select({ id: testQuestions.questionId }).from(testQuestions).where(eq(testQuestions.testId, testId))).map((q) => q.id);
  const chosen = (await choose(section, used)).filter((q) => !used.includes(q.id));
  if (chosen.some((q) => (section.type && q.type !== section.type) || (section.subjectId && q.subjectId !== section.subjectId))) throw new UserError("Choose questions that match this section's subject and type.");
  if (used.length + chosen.length > MAX_QUESTIONS) throw new UserError(`A test can have at most ${MAX_QUESTIONS} questions.`);
  if (chosen.length) await bank.tx.insert(testQuestions).values(chosen.map((q) => ({ tenantId: tenantOf(bank), testId, sectionId, questionId: q.id })));
  return chosen.length;
}

export const addQuestions = (actor: Actor, testId: string, sectionId: string, ids: string[]) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, testId, "draft");
    if (!ids.length) throw new UserError("Tick at least one question.");
    return addTo(bank, testId, sectionId, async () => {
      const found = await usableQuestions(bank, inArray(questions.id, ids));
      if (found.length !== new Set(ids).size) throw new UserError("Some of these questions can no longer be used. Reload the page.");
      return ids.map((id) => found.find((q) => q.id === id)!);
    });
  });

export type AutoPick = { chapterIds: string[]; easy: number; medium: number; hard: number };

/** Picks at random from approved questions, in the college's bank and the shared one. */
export const autoPick = (actor: Actor, testId: string, sectionId: string, want: AutoPick) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, testId, "draft");
    if (!want.chapterIds.length) throw new UserError("Choose at least one chapter.");
    const levels = ["easy", "medium", "hard"] as const;
    if (!levels.some((l) => want[l] > 0)) throw new UserError("Say how many questions to add.");
    const short: string[] = [];
    const added = await addTo(bank, testId, sectionId, async (section, used) => {
      const pool = (await usableQuestions(bank, and(inArray(questions.chapterId, want.chapterIds), section.type ? sql`${questions.liveVersionId} in (select id from question_versions where type = ${section.type})` : undefined))).filter((q) => !used.includes(q.id));
      return levels.flatMap((level) => {
        const matching = pool.filter((q) => q.difficulty === level).map((q) => ({ q, at: Math.random() })).sort((a, b) => a.at - b.at).slice(0, want[level]);
        if (matching.length < want[level]) short.push(`${want[level] - matching.length} ${level}`);
        return matching.map((m) => m.q);
      });
    });
    return { added, short: short.length ? `Not enough approved questions: ${short.join(", ")} short.` : "" };
  });

export const removeQuestion = (actor: Actor, testId: string, linkId: string) =>
  inCollege(actor, async (bank) => {
    await loadTest(bank, actor, testId, "draft");
    await bank.tx.delete(testQuestions).where(and(eq(testQuestions.id, linkId), eq(testQuestions.testId, testId)));
  });

/** Freezes the paper and its marking key. Later edits to questions do not reach it. */
export const publishTest = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "draft");
    const [plan, links] = [await sectionsOf(bank, id), await questionsOf(bank, id)];
    const empty = plan.find((s) => !links.some((l) => l.sectionId === s.id));
    if (empty) throw new UserError(`Add questions to ${empty.name}, or remove that section.`);
    const missing = links.filter((l) => !l.question).length;
    if (missing) throw new UserError(`${missing === 1 ? "1 question" : `${missing} questions`} can no longer be used. Remove them first.`);
    const rules = (s: (typeof plan)[number]) => ({ id: s.id, correct: s.correct, wrong: s.wrong, partial: s.partial, maxAnswers: s.maxAnswers });
    const inSection = (s: (typeof plan)[number]) => links.filter((l) => l.sectionId === s.id);
    const paper: Paper = {
      title: test.title, instructions: test.instructions, durationMinutes: test.durationMinutes, mode: test.mode, shuffleQuestions: test.shuffleQuestions, shuffleOptions: test.shuffleOptions,
      // Named fields only. Copying the whole question here would send its answer to students.
      sections: plan.map((s) => ({ ...rules(s), name: s.name, questions: inSection(s).map(({ id: q, question }) => ({ id: q, type: question!.type, stem: question!.stem, options: question!.options.map((o) => ({ id: o.id, text: o.text })) })) })),
    };
    const key: KeySection[] = plan.map((s) => ({ ...rules(s), questions: inSection(s).map(({ id: q, question }) => ({ id: q, type: question!.type, correct: question!.correct, answer: question!.numericAnswer, tolerance: question!.tolerance, subject: question!.subjectId, chapter: question!.chapter, explanation: question!.explanation.en ?? "" })) }));
    await bank.tx.insert(publishedPapers).values({ testId: id, tenantId: tenantOf(bank), paper });
    await bank.tx.insert(paperKeys).values({ testId: id, tenantId: tenantOf(bank), sections: key });
    for (const l of links) await bank.tx.update(testQuestions).set({ versionId: l.question!.versionId }).where(eq(testQuestions.id, l.id));
    await bank.tx.update(tests).set({ status: "published", publishedAt: new Date() }).where(eq(tests.id, id));
    await bank.log("test.published", { title: test.title, questions: links.length });
  });

export const deleteTest = async (actor: Actor, id: string) => {
  try {
    await inCollege(actor, async (bank) => {
      const test = await loadTest(bank, actor, id);
      await bank.tx.delete(tests).where(eq(tests.id, id));
      await bank.log("test.deleted", { title: test.title });
    });
  } catch (e) {
    if (isForeignKeyViolation(e)) throw new UserError("Students have already taken this test, so it cannot be deleted.");
    throw e;
  }
};

const checkWindow = (opensAt: Date, closesAt: Date) => {
  if (closesAt <= opensAt) throw new UserError("The closing time must be after the opening time.");
  if (closesAt <= new Date()) throw new UserError("The closing time has already passed.");
};

export const assignTest = async (actor: Actor, id: string, sectionIds: string[], opensAt: Date, closesAt: Date) => {
  checkWindow(opensAt, closesAt);
  if (!sectionIds.length) throw new UserError("Choose at least one section.");
  try {
    await inCollege(actor, async (bank) => {
      const test = await loadTest(bank, actor, id, "published");
      const allowed = (await assignable(bank, actor)).map((s) => s.id);
      if (sectionIds.some((s) => !allowed.includes(s))) throw new UserError("Choose sections from the list.");
      await bank.tx.insert(testAssignments).values(sectionIds.map((sectionId) => ({ tenantId: tenantOf(bank), testId: id, sectionId, opensAt, closesAt })));
      await bank.log("test.assigned", { title: test.title, sections: sectionIds.length });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("One of these sections already has this test. Change its times instead.");
    throw e;
  }
};

/** Also moves the deadline of students who are taking the test now. */
export const changeTimes = (actor: Actor, id: string, assignmentId: string, opensAt: Date, closesAt: Date) => {
  checkWindow(opensAt, closesAt);
  return inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "published");
    const [row] = await bank.tx.update(testAssignments).set({ opensAt, closesAt }).where(and(eq(testAssignments.id, assignmentId), eq(testAssignments.testId, id))).returning();
    if (!row) throw new UserError("This section no longer has the test.");
    await bank.tx
      .update(attempts)
      .set({ deadlineAt: sql`least(${attempts.startedAt} + make_interval(mins => ${test.durationMinutes}), ${closesAt.toISOString()}::timestamptz) + make_interval(mins => ${attempts.extraMinutes})` })
      .where(and(eq(attempts.testId, id), eq(attempts.status, "in_progress"), sql`${attempts.deadlineAt} > now()`, inArray(attempts.studentId, bank.tx.select({ id: enrolments.studentId }).from(enrolments).where(eq(enrolments.sectionId, row.sectionId)))));
    await bank.log("test.times_changed", { title: test.title });
  });
};

export const unassignTest = (actor: Actor, id: string, assignmentId: string) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "published");
    const [row] = await bank.tx.delete(testAssignments).where(and(eq(testAssignments.id, assignmentId), eq(testAssignments.testId, id))).returning();
    if (!row) return;
    const [taken] = await bank.tx.select({ id: attempts.id }).from(attempts).innerJoin(enrolments, and(eq(enrolments.studentId, attempts.studentId), eq(enrolments.sectionId, row.sectionId))).where(eq(attempts.testId, id)).limit(1);
    if (taken) throw new UserError("Students in this section have already started, so it cannot be removed.");
    await bank.log("test.unassigned", { title: test.title });
  });

/** Adds answers that reached us after time ran out, then marks the attempt again. */
export const acceptLate = (actor: Actor, id: string, attemptId: string) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "published");
    const [attempt] = await bank.tx.select().from(attempts).where(and(eq(attempts.id, attemptId), eq(attempts.testId, id), eq(attempts.status, "submitted"))).for("update");
    if (!attempt) throw new UserError("This attempt no longer exists.");
    const events = await bank.tx.select().from(attemptEvents).where(and(eq(attemptEvents.attemptId, attemptId), inArray(attemptEvents.type, ["late_answers", "old_device_answers"]))).orderBy(asc(attemptEvents.id));
    const of = (type: string) => events.filter((e) => e.type === type).flatMap((e) => e.answers ?? []);
    await writeAnswers(bank.tx, attempt, of("late_answers"));
    // Numbers from two devices cannot be compared, so an old device only fills questions left blank.
    const answered = new Set((await bank.tx.select({ q: attemptAnswers.questionId }).from(attemptAnswers).where(and(eq(attemptAnswers.attemptId, attemptId), sql`jsonb_array_length(${attemptAnswers.response}) > 0`))).map((a) => a.q));
    await writeAnswers(bank.tx, attempt, of("old_device_answers").filter((a) => !answered.has(a.q)), true);
    await bank.tx.insert(attemptEvents).values({ tenantId: attempt.tenantId, attemptId, type: "late_accepted" });
    await markAttempt(bank.tx, attempt);
    await bank.log("test.late_accepted", { title: test.title });
  });

export const releaseResults = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "published");
    await finishExpired(bank.tx, { testId: id });
    await bank.tx.update(tests).set({ resultsReleasedAt: new Date() }).where(and(eq(tests.id, id), isNull(tests.resultsReleasedAt)));
    await bank.log("test.released", { title: test.title });
  });

/** Keeps the newest change to each question, whatever order saves arrive in. */
export async function writeAnswers(tx: Bank["tx"], attempt: { id: string; tenantId: string }, list: { q: string; r: string[]; m: boolean; s: number; t: number }[], replace = false) {
  const newest = new Map<string, (typeof list)[number]>();
  for (const a of list) if ((newest.get(a.q)?.s ?? 0) < a.s) newest.set(a.q, a);
  if (!newest.size) return;
  await tx
    .insert(attemptAnswers)
    .values([...newest.values()].map((a) => ({ attemptId: attempt.id, tenantId: attempt.tenantId, questionId: a.q, response: a.r, forReview: a.m, seq: a.s, timeMs: a.t })))
    .onConflictDoUpdate({
      target: [attemptAnswers.attemptId, attemptAnswers.questionId],
      set: { response: sql`excluded.response`, forReview: sql`excluded.for_review`, seq: sql`excluded.seq`, timeMs: sql`excluded.time_ms` },
      setWhere: replace ? undefined : sql`${attemptAnswers.seq} < excluded.seq`,
    });
}

// ---- platform admin
export const listAllTemplates = () => withPlatform((tx) => tx.select().from(examTemplates).orderBy(asc(examTemplates.name), desc(examTemplates.year)));
export const templateInput = z.object({ name: z.string().trim().min(2, "Name the pattern.").max(60), year: whole("Year", 2020, 2100), durationMinutes: whole("Duration", 1, 600), verified: z.boolean(), sections: z.array(sectionInput).min(1, "Add at least one section.").max(20) });

export async function saveTemplate(actor: PlatformActor, id: string | null, input: z.infer<typeof templateInput>) {
  try {
    await withPlatform(async (tx) => {
      if (id) await tx.update(examTemplates).set(input).where(eq(examTemplates.id, id));
      else await tx.insert(examTemplates).values(input);
      await logPlatformAction(tx, actor, null, "template.saved", { name: input.name, year: input.year });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("There is already a pattern with this name and year.");
    if (isForeignKeyViolation(e)) throw new UserError("Choose a subject from the list.");
    throw e;
  }
}
