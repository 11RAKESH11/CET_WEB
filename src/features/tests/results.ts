import { and, asc, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  academicYears, attemptAnswers, attemptEvents, attempts, classes, enrolments, keyChanges, publishedPapers, sections, subjects, testAssignments, tests, users, type ChapterMarks, type KeyQuestion, type KeySection, type Marked, type PaperQuestion, type PaperSection,
} from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Bank } from "@/features/questions/scope";
import { requireRole, type Actor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";
import { currentKey, finishExpired, remarkTest } from "./finish";
import { arrange } from "./order";
import { inCollege, loadTest, viewTest } from "./service";

const sectionName = sql<string>`${classes.name} || ' ' || ${sections.name}`;
const count = (...types: string[]) => sql<number>`count(*) filter (where ${inArray(attemptEvents.type, types as never[])})::int`;
const lastEvent = (...types: string[]) => sql`coalesce(max(${attemptEvents.id}) filter (where ${inArray(attemptEvents.type, types as never[])}), 0)`;

/** Everyone the test was given to, with their section. */
const peopleOf = (bank: Bank, testId: string, only?: string[]) =>
  bank.tx
    .select({ id: users.id, name: users.name, loginId: users.loginId, section: sectionName, sectionId: sections.id })
    .from(testAssignments).innerJoin(enrolments, eq(enrolments.sectionId, testAssignments.sectionId)).innerJoin(users, eq(users.id, enrolments.studentId)).innerJoin(sections, eq(sections.id, testAssignments.sectionId)).innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(testAssignments.testId, testId), only ? inArray(sections.id, only) : undefined, or(eq(users.status, "active"), sql`exists (select 1 from attempts a where a.student_id = ${users.id} and a.test_id = ${testId})`)))
    .orderBy(asc(classes.name), asc(sections.name), asc(users.loginId));

const partMarks = (key: KeySection[], marked: Record<string, Marked>) => key.map((s) => Math.round(s.questions.reduce((n, q) => n + (marked[q.id]?.marks ?? 0), 0) * 10000) / 10000);

/** One row per student, using each student's best finished attempt. Equal scores share a rank. */
export const getMarks = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const { test, manage, only } = await viewTest(bank, actor, id);
    await finishExpired(bank.tx, { testId: id });
    const people = await peopleOf(bank, id, only);
    const [paper] = await bank.tx.select({ paper: publishedPapers.paper }).from(publishedPapers).where(eq(publishedPapers.testId, id));
    const key = await currentKey(bank.tx, id);
    const all = await bank.tx
      .select({
        id: attempts.id, studentId: attempts.studentId, number: attempts.number, status: attempts.status, endedBy: attempts.endedBy, score: attempts.score, maxScore: attempts.maxScore, marked: attempts.marked,
        left: count("tab_hidden"), switched: count("device_switched"), extra: attempts.extraMinutes, late: sql<boolean>`${lastEvent("late_answers", "old_device_answers")} > ${lastEvent("late_accepted")}`,
      })
      .from(attempts).leftJoin(attemptEvents, eq(attemptEvents.attemptId, attempts.id)).where(eq(attempts.testId, id)).groupBy(attempts.id).orderBy(asc(attempts.number));
    const byStudent = new Map<string, typeof all>();
    for (const a of all) byStudent.set(a.studentId, [...(byStudent.get(a.studentId) ?? []), a]);
    const bestOf = (own: typeof all) => own.filter((a) => a.status === "submitted").sort((x, y) => (y.score ?? 0) - (x.score ?? 0))[0];
    const scores = [...byStudent.values()].flatMap((own) => bestOf(own)?.score ?? []).sort((a, b) => b - a);
    const rows = people.map((p) => {
      const own = byStudent.get(p.id) ?? [];
      const found = bestOf(own);
      const { marked, ...best } = found ?? { marked: null };
      return {
        ...p, attempts: own.length, best: found ? (best as Omit<typeof found, "marked">) : undefined, rank: found ? scores.indexOf(found.score ?? 0) + 1 : undefined, parts: found ? partMarks(key, marked ?? {}) : undefined,
        open: own.some((a) => a.status === "in_progress"), late: own.filter((a) => a.status === "submitted" && a.late).map((a) => a.id),
      };
    });
    return { test, manage, rows, parts: paper!.paper.sections.map((s) => s.name) };
  });
export type MarksData = Awaited<ReturnType<typeof getMarks>>;

const best = (testId: string, only?: string[]) => sql`(
  select distinct on (student_id) id from attempts where test_id = ${testId} and status = 'submitted'
  ${only ? sql`and student_id in (select student_id from enrolments where ${inArray(sql`section_id`, only)})` : sql``}
  order by student_id, score desc, number)`;

export type QuestionReport = { id: string; q: PaperQuestion; section: PaperSection; key: KeyQuestion; right: number; partial: number; wrong: number; blank: number; seconds: number; topWrong?: { answer: string; times: number } };

const letters = (q: PaperQuestion, response: string[]) => (q.type === "numerical" ? response.join() : response.map((r) => String.fromCharCode(65 + q.options.findIndex((o) => o.id === r))).sort().join(", "));

export const getReport = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const { test, manage, only } = await viewTest(bank, actor, id);
    await finishExpired(bank.tx, { testId: id });
    const [row] = await bank.tx.select({ paper: publishedPapers.paper }).from(publishedPapers).where(eq(publishedPapers.testId, id));
    const key = new Map((await currentKey(bank.tx, id)).flatMap((s) => s.questions.map((q) => [q.id, q] as const)));
    const chosen = best(id, only);
    const [summary] = await bank.tx.execute<{ n: number; average: number; highest: number; lowest: number; median: number; most: number }>(sql`
      select count(*)::int as n, avg(score) as average, max(score) as highest, min(score) as lowest, percentile_cont(0.5) within group (order by score) as median, max(max_score) as most from attempts where id in ${chosen}`);
    const statuses = await bank.tx.execute<{ q: string; status: Marked["status"]; n: number }>(sql`select m.key as q, m.value->>'status' as status, count(*)::int as n from attempts a, jsonb_each(a.marked) m where a.id in ${chosen} group by 1, 2`);
    const replies = await bank.tx.execute<{ q: string; r: string[]; n: number; ms: number }>(sql`select question_id as q, response as r, count(*)::int as n, sum(time_ms)::float8 as ms from attempt_answers where attempt_id in ${chosen} group by 1, 2 order by 3 desc`);
    const chapters = await bank.tx.execute<ChapterMarks>(sql`select c->>'subject' as subject, c->>'chapter' as chapter, sum((c->>'right')::int)::int as "right", sum((c->>'wrong')::int)::int as wrong, sum((c->>'blank')::int)::int as blank from attempts a, jsonb_array_elements(a.breakdown) c where a.id in ${chosen} group by 1, 2`);
    const changes = await bank.tx.select().from(keyChanges).where(eq(keyChanges.testId, id)).orderBy(desc(keyChanges.id));
    const wrongIn = (q: PaperQuestion, r: string[]) => {
      const k = key.get(q.id)!;
      if (!r.length || k.rule) return false;
      if (q.type === "numerical") return Math.abs(Number(r[0]) - (k.answer ?? NaN)) > k.tolerance + 1e-9;
      return q.type === "single" ? !k.correct.includes(r[0]!) : [...r].sort().join() !== [...k.correct].sort().join();
    };
    const questions: QuestionReport[] = row!.paper.sections.flatMap((section) => section.questions.map((q) => {
      const n = (...s: Marked["status"][]) => statuses.filter((x) => x.q === q.id && s.includes(x.status)).reduce((t, x) => t + x.n, 0);
      const own = replies.filter((x) => x.q === q.id);
      const top = own.find((x) => wrongIn(q, x.r));
      const seen = own.reduce((t, x) => t + x.n, 0);
      return { id: q.id, q, section, key: key.get(q.id)!, right: n("correct"), partial: n("partial"), wrong: n("wrong"), blank: n("blank"), seconds: seen ? Math.round(own.reduce((t, x) => t + x.ms, 0) / seen / 1000) : 0, topWrong: top && { answer: letters(q, top.r), times: top.n } };
    }));
    const absent = (await peopleOf(bank, id, only)).length - summary!.n;
    return { test, manage, summary: summary!, absent, questions, chapters: weakestFirst([...chapters]), changes };
  });

export const share = (c: { right: number; wrong: number; blank: number }) => { const all = c.right + c.wrong + c.blank; return all ? Math.round((c.right / all) * 100) : 0; };
const weakestFirst = <T extends ChapterMarks>(list: T[]) => list.sort((a, b) => share(a) - share(b) || a.chapter.localeCompare(b.chapter));

// ---- corrections
export const correctionInput = z.object({
  action: z.enum(["key", "everyone", "cancel"], "Choose what to change."), correct: z.array(z.string().max(10)).max(6), answer: z.coerce.number("Type the correct number.").nullable(), tolerance: z.coerce.number("Type the accepted difference as a number.").min(0, "The accepted difference cannot be negative."),
  reason: z.string().trim().min(3, "Write a short reason. It is kept with the change.").max(300, "The reason can have at most 300 characters."),
});

/** Changes one answer, then marks every finished attempt again. Everything happens together or not at all. */
export const correctKey = (actor: Actor, id: string, questionId: string, input: z.infer<typeof correctionInput>) =>
  inCollege(actor, async (bank) => {
    const test = await loadTest(bank, actor, id, "published");
    const key = (await currentKey(bank.tx, id)).flatMap((s) => s.questions).find((q) => q.id === questionId);
    const [row] = await bank.tx.select({ paper: publishedPapers.paper }).from(publishedPapers).where(eq(publishedPapers.testId, id));
    const q = row!.paper.sections.flatMap((s) => s.questions).find((x) => x.id === questionId);
    if (!key || !q) throw new UserError("This question is not in the test.");
    const change = { correct: key.correct, answer: key.answer, tolerance: key.tolerance };
    if (input.action === "key") {
      if (q.type === "numerical") {
        if (input.answer === null) throw new UserError("Type the correct number.");
        Object.assign(change, { answer: input.answer, tolerance: input.tolerance });
      } else {
        const correct = [...new Set(input.correct)];
        if (!correct.length || correct.some((c) => !q.options.some((o) => o.id === c))) throw new UserError("Tick the correct option.");
        change.correct = correct;
      }
    }
    await bank.tx.insert(keyChanges).values({ tenantId: actor.tenantId, testId: id, questionId, action: input.action, ...change, reason: input.reason, personName: actor.name });
    const n = await remarkTest(bank.tx, id);
    await bank.log("test.key_changed", { title: test.title, reason: input.reason });
    return n;
  });

// ---- while a test is running
export const getLive = (actor: Actor, id: string) =>
  inCollege(actor, async (bank) => {
    const { test, manage, only } = await viewTest(bank, actor, id);
    await finishExpired(bank.tx, { testId: id });
    const people = await peopleOf(bank, id, only);
    const [total] = await bank.tx.execute<{ n: number }>(sql`select count(*)::int as n from test_questions where test_id = ${id}`);
    const latest = await bank.tx
      .select({
        id: attempts.id, studentId: attempts.studentId, status: attempts.status, deadlineAt: attempts.deadlineAt, lastSeenAt: attempts.lastSeenAt, extra: attempts.extraMinutes,
        answered: sql<number>`(select count(*)::int from attempt_answers x where x.attempt_id = attempts.id and jsonb_array_length(x.response) > 0)`, left: sql<number>`(select count(*)::int from attempt_events e where e.attempt_id = attempts.id and e.type = 'tab_hidden')`,
      })
      .from(attempts).where(eq(attempts.testId, id)).orderBy(asc(attempts.number));
    const last = new Map(latest.map((a) => [a.studentId, a]));
    const sectionsHere = [...new Map(people.map((p) => [p.sectionId, p.section])).entries()].map(([sid, name]) => ({ id: sid, name }));
    return { test, manage, questions: total!.n, sections: sectionsHere, rows: people.map((p) => ({ ...p, attempt: last.get(p.id) })), now: new Date() };
  });

/**
 * Gives more minutes to one student, a section, or everyone still writing.
 * For one student it also reopens a test that has already ended, for example after a power cut.
 */
export const giveExtraTime = (actor: Actor, id: string, who: { attemptId?: string; sectionId?: string }, minutes: number) =>
  inCollege(actor, async (bank) => {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new UserError("Give between 1 and 180 minutes.");
    const test = await loadTest(bank, actor, id, "published");
    if (!who.attemptId) await finishExpired(bank.tx, { testId: id });
    const inSection = who.sectionId ? inArray(attempts.studentId, bank.tx.select({ id: enrolments.studentId }).from(enrolments).where(eq(enrolments.sectionId, who.sectionId))) : undefined;
    const rows = await bank.tx.select().from(attempts).where(and(eq(attempts.testId, id), who.attemptId ? eq(attempts.id, who.attemptId) : and(eq(attempts.status, "in_progress"), inSection))).for("update");
    if (!rows.length) throw new UserError("Nobody is taking the test now.");
    const reopened = rows.filter((a) => a.status === "submitted");
    if (reopened.length && test.mode === "practice") throw new UserError("A practice test can simply be taken again.");
    if (reopened.length && test.resultsReleasedAt) throw new UserError("The marks are released, so this test cannot be reopened.");
    await bank.tx
      .update(attempts)
      .set({
        // Counted from now if the time was already up, so nobody gets less than the minutes given.
        deadlineAt: sql`greatest(${attempts.deadlineAt}, now()) + make_interval(mins => ${minutes})`,
        extraMinutes: sql`${attempts.extraMinutes} + ${minutes}::int + ceil(greatest(0, extract(epoch from now() - ${attempts.deadlineAt})) / 60)::int`,
        status: "in_progress", submittedAt: null, endedBy: null, score: null, maxScore: null, marked: null, breakdown: null,
      })
      .where(inArray(attempts.id, rows.map((a) => a.id)));
    await bank.tx.insert(attemptEvents).values(rows.map((a) => ({ tenantId: a.tenantId, attemptId: a.id, type: a.status === "submitted" ? ("reopened" as const) : ("extra_time" as const) })));
    await bank.log("test.extra_time", { title: test.title, minutes, students: rows.length });
    return { students: rows.length, reopened: reopened.length };
  });

// ---- students: their own results, and only once they may see them
const visible = or(eq(tests.mode, "practice"), isNotNull(tests.resultsReleasedAt));

export function getOwnResult(actor: Actor, testId: string, number?: number) {
  requireRole(actor, "student");
  return withTenant(actor.tenantId, async (tx) => {
    await finishExpired(tx, { studentId: actor.userId });
    const own = await tx.select({ attempt: attempts, test: tests }).from(attempts).innerJoin(tests, eq(tests.id, attempts.testId)).where(and(eq(attempts.testId, testId), eq(attempts.studentId, actor.userId), eq(attempts.status, "submitted"), visible)).orderBy(desc(attempts.number));
    const picked = own.find((o) => o.attempt.number === number) ?? own[0];
    if (!picked) return;
    const { attempt, test } = picked;
    const [row] = await tx.select({ paper: publishedPapers.paper }).from(publishedPapers).where(eq(publishedPapers.testId, testId));
    const key = new Map((await currentKey(tx, testId)).flatMap((s) => s.questions.map((q) => [q.id, q] as const)));
    const answers = new Map((await tx.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, attempt.id))).map((a) => [a.questionId, a]));
    const [place] = test.mode === "strict"
      ? await tx.execute<{ rank: number; of: number }>(sql`select 1 + count(*) filter (where score > ${attempt.score}::float8)::int as rank, count(*)::int as of from (select max(score) as score from attempts where test_id = ${testId} and status = 'submitted' group by student_id) s`)
      : [];
    return {
      title: test.title, number: attempt.number, attempts: own.map((o) => ({ number: o.attempt.number, score: o.attempt.score! })).reverse(), score: attempt.score!, maxScore: attempt.maxScore!, place, chapters: weakestFirst(attempt.breakdown ?? []),
      questions: arrange(row!.paper, attempt.seed).flatMap((section) => section.questions.map((q) => ({ q, section, key: key.get(q.id)!, response: answers.get(q.id)?.response ?? [], seconds: Math.round((answers.get(q.id)?.timeMs ?? 0) / 1000), marked: attempt.marked![q.id]! }))),
    };
  });
}
export type OwnResult = NonNullable<Awaited<ReturnType<typeof getOwnResult>>>;

/** Every finished test the student may see, and totals for each chapter. */
export function getProgress(actor: Actor) {
  requireRole(actor, "student");
  return withTenant(actor.tenantId, async (tx) => {
    const rows = await tx.select({ testId: tests.id, title: tests.title, mode: tests.mode, number: attempts.number, at: attempts.submittedAt, score: attempts.score, maxScore: attempts.maxScore, breakdown: attempts.breakdown }).from(attempts).innerJoin(tests, eq(tests.id, attempts.testId))
      .where(and(eq(attempts.studentId, actor.userId), eq(attempts.status, "submitted"), visible)).orderBy(asc(attempts.submittedAt));
    const chapters = new Map<string, ChapterMarks>();
    for (const c of rows.flatMap((r) => r.breakdown ?? [])) {
      const kept = chapters.get(`${c.subject}|${c.chapter}`) ?? { subject: c.subject, chapter: c.chapter, right: 0, wrong: 0, blank: 0 };
      chapters.set(`${c.subject}|${c.chapter}`, { ...kept, right: kept.right + c.right, wrong: kept.wrong + c.wrong, blank: kept.blank + c.blank });
    }
    const names = new Map((await tx.select().from(subjects)).map((s) => [s.id, s.name]));
    return { tests: rows, chapters: weakestFirst([...chapters.values()]).map((c) => ({ ...c, subject: names.get(c.subject) ?? c.subject })) };
  });
}

// ---- college admin
/** Compares sections across this year's strict tests. Practice is left out, because it can be repeated. */
export function getCollegeReport(actor: Actor) {
  requireRole(actor, "college_admin");
  return withTenant(actor.tenantId, async (tx) => {
    await finishExpired(tx, {});
    const base = sql`(select distinct on (a.test_id, a.student_id) a.id, a.test_id, a.student_id, a.score, a.max_score, a.breakdown, e.section_id from attempts a join tests t on t.id = a.test_id and t.mode = 'strict'
      join enrolments e on e.student_id = a.student_id join academic_years y on y.id = e.year_id and y.is_current join test_assignments ta on ta.test_id = a.test_id and ta.section_id = e.section_id where a.status = 'submitted' order by a.test_id, a.student_id, a.score desc)`;
    const accuracy = await tx.execute<{ sectionId: string; subject: string; right: number; wrong: number; blank: number }>(sql`select b.section_id as "sectionId", c->>'subject' as subject, sum((c->>'right')::int)::int as "right", sum((c->>'wrong')::int)::int as wrong, sum((c->>'blank')::int)::int as blank from ${base} b, jsonb_array_elements(b.breakdown) c group by 1, 2`);
    const averages = await tx.execute<{ testId: string; sectionId: string; n: number; percent: number }>(sql`select b.test_id as "testId", b.section_id as "sectionId", count(*)::int as n, avg(100 * b.score / nullif(b.max_score, 0))::float8 as percent from ${base} b group by 1, 2`);
    const places = await tx.select({ id: sections.id, name: sectionName }).from(sections).innerJoin(classes, eq(classes.id, sections.classId)).innerJoin(academicYears, and(eq(academicYears.id, sections.yearId), eq(academicYears.isCurrent, true))).orderBy(asc(classes.name), asc(sections.name));
    const given = await tx.execute<{ testId: string; title: string; sectionId: string; opensAt: string; students: number }>(sql`select t.id as "testId", t.title, a.section_id as "sectionId", a.opens_at as "opensAt", (select count(*)::int from enrolments e join users u on u.id = e.student_id and u.status = 'active' where e.section_id = a.section_id) as students
      from tests t join test_assignments a on a.test_id = t.id where t.mode = 'strict' and a.opens_at <= now() order by a.opens_at desc limit 300`);
    return { sections: places, subjects: await tx.select().from(subjects).orderBy(asc(subjects.name)), accuracy: [...accuracy], tests: given.map((g) => ({ ...g, ...averages.find((a) => a.testId === g.testId && a.sectionId === g.sectionId) })) };
  });
}
