import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { isUniqueViolation } from "@/db/errors";
import { academicYears, attemptAnswers, attemptEvents, attempts, collegeSettings, enrolments, guardianConsents, publishedPapers, testAssignments, tests, type EventType, type Paper, type SavedAnswer } from "@/db/schema";
import { withTenant, type Tx } from "@/db/tenant";
import { requireRole, type Actor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";
import { finishAttempt, finishExpired, GRACE_MS } from "./finish";
import { writeAnswers } from "./service";

// Everything a student's browser can reach. This file must never read paper_keys or answer_keys.

const device = z.string().regex(/^[\w-]{8,64}$/);
const answer = z.object({ q: z.uuid(), r: z.array(z.string().max(40)).max(6), m: z.boolean(), s: z.number().int().min(1).max(2_000_000_000), t: z.number().int().min(0).max(86_400_000) });
export const startInput = z.object({ testId: z.uuid(), device, code: z.string().max(40).default(""), takeOver: z.boolean().default(false) });
export const saveInput = z.object({ device, answers: z.array(answer).max(300), events: z.array(z.enum(["tab_hidden", "fullscreen_left"])).max(50).default([]) });

type Loaded = { json: string; paper: Paper; options: Map<string, Set<string> | null> };
const papers = new Map<string, Loaded>();

/** Published papers never change, so each server keeps recent ones in memory. */
async function loadPaper(tx: Tx, tenantId: string, testId: string): Promise<Loaded> {
  const key = `${tenantId}:${testId}`;
  const kept = papers.get(key);
  if (kept) return kept;
  const [row] = await tx.select().from(publishedPapers).where(eq(publishedPapers.testId, testId));
  if (!row) throw new UserError("This test no longer exists.");
  const options = new Map(row.paper.sections.flatMap((s) => s.questions.map((q) => [q.id, q.type === "numerical" ? null : new Set(q.options.map((o) => o.id))] as const)));
  const loaded = { json: JSON.stringify(row.paper), paper: row.paper, options };
  if (papers.size >= 50) papers.delete(papers.keys().next().value!);
  papers.set(key, loaded);
  return loaded;
}

/** The test, if it is assigned to this student's section this year. */
async function findAssigned(tx: Tx, actor: Actor, testId?: string) {
  return tx
    .select({ test: tests, opensAt: testAssignments.opensAt, closesAt: testAssignments.closesAt })
    .from(enrolments)
    .innerJoin(academicYears, and(eq(academicYears.id, enrolments.yearId), eq(academicYears.isCurrent, true)))
    .innerJoin(testAssignments, eq(testAssignments.sectionId, enrolments.sectionId))
    .innerJoin(tests, eq(tests.id, testAssignments.testId))
    .where(and(eq(enrolments.studentId, actor.userId), testId ? eq(tests.id, testId) : undefined))
    .orderBy(asc(testAssignments.opensAt));
}

export type StudentTest = {
  id: string; title: string; mode: "practice" | "strict"; durationMinutes: number; opensAt: Date; closesAt: Date; state: "upcoming" | "open" | "in_progress" | "done" | "missed";
  attempts: number; needsCode: boolean; instructions: string; result?: { score: number; maxScore: number }; waitingForResult: boolean;
};

function describe(row: Awaited<ReturnType<typeof findAssigned>>[number], own: (typeof attempts.$inferSelect)[]): StudentTest {
  const { test, opensAt, closesAt } = row;
  const now = new Date();
  const done = own.filter((a) => a.status === "submitted");
  const inWindow = now >= opensAt && now < closesAt;
  const state = own.some((a) => a.status === "in_progress") ? "in_progress" : now < opensAt ? "upcoming" : inWindow && (test.mode === "practice" || !done.length) ? "open" : done.length ? "done" : "missed";
  const visible = test.mode === "practice" || !!test.resultsReleasedAt;
  const best = [...done].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  return {
    id: test.id, title: test.title, mode: test.mode, durationMinutes: test.durationMinutes, opensAt, closesAt, state, attempts: done.length, needsCode: !!test.accessCode, instructions: test.instructions,
    result: visible && best ? { score: best.score ?? 0, maxScore: best.maxScore ?? 0 } : undefined, waitingForResult: !visible && !!best,
  };
}

export function listStudentTests(actor: Actor): Promise<StudentTest[]> {
  requireRole(actor, "student");
  return withTenant(actor.tenantId, async (tx) => {
    await finishExpired(tx, { studentId: actor.userId });
    const rows = await findAssigned(tx, actor);
    if (!rows.length) return [];
    const own = await tx.select().from(attempts).where(and(eq(attempts.studentId, actor.userId), inArray(attempts.testId, rows.map((r) => r.test.id))));
    return rows.map((r) => describe(r, own.filter((a) => a.testId === r.test.id)));
  });
}
export const getStudentTest = async (actor: Actor, testId: string) => (await listStudentTests(actor)).find((t) => t.id === testId);

const event = (tx: Tx, attempt: { id: string; tenantId: string }, type: EventType, answers?: SavedAnswer[]) => tx.insert(attemptEvents).values({ tenantId: attempt.tenantId, attemptId: attempt.id, type, answers });

export type Started = { kind: "started"; attemptId: string; seed: number; now: number; deadline: number; answers: SavedAnswer[]; paperJson: string } | { kind: "other_device" };

export async function startAttempt(actor: Actor, input: z.infer<typeof startInput>): Promise<Started> {
  requireRole(actor, "student");
  try {
    return await begin(actor, input);
  } catch (e) {
    // Two taps on Start at once: the first made the attempt, so this one joins it.
    if (isUniqueViolation(e)) return begin(actor, input);
    throw e;
  }
}

function begin(actor: Actor, input: z.infer<typeof startInput>): Promise<Started> {
  return withTenant(actor.tenantId, async (tx) => {
    const mine = and(eq(attempts.testId, input.testId), eq(attempts.studentId, actor.userId));
    const open = async () => (await tx.select().from(attempts).where(and(mine, eq(attempts.status, "in_progress"))).for("update"))[0];
    let attempt = await open();
    if (attempt && Date.now() > attempt.deadlineAt.getTime() + GRACE_MS) {
      await finishAttempt(tx, attempt, "time");
      attempt = undefined;
    }
    const isNew = !attempt;
    const { json } = await loadPaper(tx, actor.tenantId, input.testId);
    if (attempt) {
      if (attempt.device !== input.device) {
        if (!input.takeOver) return { kind: "other_device" };
        await tx.update(attempts).set({ device: input.device }).where(eq(attempts.id, attempt.id));
        await event(tx, attempt, "device_switched");
      } else await event(tx, attempt, "resumed");
    } else {
      const [assigned] = await findAssigned(tx, actor, input.testId);
      if (!assigned) throw new UserError("This test is not assigned to you.");
      const { test, opensAt, closesAt } = assigned;
      const [settings] = await tx.select().from(collegeSettings);
      if (settings?.consentRequired && !(await tx.select({ id: guardianConsents.id }).from(guardianConsents).where(eq(guardianConsents.studentId, actor.userId))).length) throw new UserError("Your college has not recorded your guardian's consent yet. Ask your college office.");
      const now = new Date();
      if (now < opensAt) throw new UserError("This test has not opened yet.");
      if (now >= closesAt) throw new UserError("This test has closed.");
      const [last] = await tx.select({ number: attempts.number }).from(attempts).where(mine).orderBy(desc(attempts.number)).limit(1);
      if (last && test.mode === "strict") throw new UserError("You have already taken this test.");
      if (test.accessCode && input.code.trim().toLowerCase() !== test.accessCode.toLowerCase()) throw new UserError("The access code is wrong. Ask your invigilator.");
      const deadlineAt = new Date(Math.min(now.getTime() + test.durationMinutes * 60_000, closesAt.getTime()));
      [attempt] = await tx.insert(attempts).values({ tenantId: actor.tenantId, testId: test.id, studentId: actor.userId, number: (last?.number ?? 0) + 1, seed: randomInt(2 ** 31 - 1), device: input.device, startedAt: now, deadlineAt }).returning();
      await event(tx, attempt!, "started");
    }
    const saved = isNew ? [] : await tx.select().from(attemptAnswers).where(eq(attemptAnswers.attemptId, attempt!.id));
    return {
      kind: "started", attemptId: attempt!.id, seed: attempt!.seed, now: Date.now(), deadline: attempt!.deadlineAt.getTime(), paperJson: json,
      answers: saved.map((a) => ({ q: a.questionId, r: a.response, m: a.forReview, s: a.seq, t: a.timeMs })),
    };
  });
}

export type Saved =
  | { kind: "saved"; now: number; deadline: number }
  /** Another browser took over, so this one must stop. */
  | { kind: "moved" }
  | { kind: "finished"; late: number; result?: { score: number; maxScore: number } };

/** Safe to repeat: the browser resends until it hears back. */
export function saveAnswers(actor: Actor, attemptId: string, input: z.infer<typeof saveInput>, submit = false): Promise<Saved | undefined> {
  requireRole(actor, "student");
  return withTenant(actor.tenantId, async (tx) => {
    // The lock keeps a save and a submit from crossing.
    const [attempt] = await tx.select().from(attempts).where(and(eq(attempts.id, attemptId), eq(attempts.studentId, actor.userId))).for("update");
    if (!attempt) return;
    const { options } = await loadPaper(tx, actor.tenantId, attempt.testId);
    for (const a of input.answers) {
      const allowed = options.get(a.q);
      if (allowed === undefined || (allowed ? a.r.some((r) => !allowed.has(r)) : a.r.length > 1)) throw new UserError("These answers do not belong to this test.");
    }
    /** Answers that differ from what we have. Kept for the teacher instead of being dropped. */
    const keep = async (type: "late_answers" | "old_device_answers") => {
      const have = new Map((await tx.select({ q: attemptAnswers.questionId, s: attemptAnswers.seq, r: attemptAnswers.response }).from(attemptAnswers).where(eq(attemptAnswers.attemptId, attempt.id))).map((a) => [a.q, a]));
      const earlier = await tx.select({ answers: attemptEvents.answers }).from(attemptEvents).where(and(eq(attemptEvents.attemptId, attempt.id), eq(attemptEvents.type, type))).orderBy(asc(attemptEvents.id));
      for (const a of earlier.flatMap((e) => e.answers ?? [])) if (a.s > (have.get(a.q)?.s ?? 0)) have.set(a.q, a);
      // A newer number alone is not a new answer: the time spent on a question also raises it.
      const fresh = input.answers.filter((a) => a.s > (have.get(a.q)?.s ?? 0) && a.r.join() !== (have.get(a.q)?.r ?? []).join());
      if (fresh.length) await event(tx, attempt, type, fresh);
      return fresh.length;
    };
    if (attempt.status === "in_progress" && attempt.device !== input.device) {
      await keep("old_device_answers");
      return { kind: "moved" };
    }
    const timeUp = Date.now() > attempt.deadlineAt.getTime() + GRACE_MS;
    if (attempt.status === "submitted" || timeUp) {
      if (attempt.status === "in_progress") await finishAttempt(tx, attempt, "time");
      return { kind: "finished", late: await keep(attempt.device === input.device ? "late_answers" : "old_device_answers"), result: await visibleResult(tx, attempt.id) };
    }
    await writeAnswers(tx, attempt, input.answers);
    for (const type of input.events) await event(tx, attempt, type);
    if (!submit) {
      await tx.update(attempts).set({ lastSeenAt: new Date() }).where(eq(attempts.id, attempt.id));
      return { kind: "saved", now: Date.now(), deadline: attempt.deadlineAt.getTime() };
    }
    await finishAttempt(tx, attempt, Date.now() >= attempt.deadlineAt.getTime() ? "time" : "student", { lastSeenAt: new Date() });
    return { kind: "finished", late: 0, result: await visibleResult(tx, attempt.id) };
  });
}

async function visibleResult(tx: Tx, attemptId: string) {
  const [row] = await tx.select({ score: attempts.score, maxScore: attempts.maxScore, mode: tests.mode, released: tests.resultsReleasedAt }).from(attempts).innerJoin(tests, eq(tests.id, attempts.testId)).where(eq(attempts.id, attemptId));
  return row && (row.mode === "practice" || row.released) ? { score: row.score!, maxScore: row.maxScore! } : undefined;
}

