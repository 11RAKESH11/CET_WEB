import { and, asc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { attemptAnswers, attemptEvents, attempts, keyChanges, paperKeys, type KeySection } from "@/db/schema";
import type { Tx } from "@/db/tenant";
import { markPaper } from "./marking";

/** Time for the last save to arrive after the deadline. */
export const GRACE_MS = 30_000;

type Attempt = typeof attempts.$inferSelect;

/** The published key with every correction applied. */
export async function currentKey(tx: Tx, testId: string): Promise<KeySection[]> {
  const [[key], changes] = await Promise.all([tx.select().from(paperKeys).where(eq(paperKeys.testId, testId)), tx.select().from(keyChanges).where(eq(keyChanges.testId, testId)).orderBy(asc(keyChanges.id))]);
  const newest = new Map(changes.map((c) => [c.questionId, c]));
  return key!.sections.map((s) => ({
    ...s,
    questions: s.questions.map((q) => {
      const c = newest.get(q.id);
      if (!c) return q;
      return c.action === "key" ? { ...q, correct: c.correct, answer: c.answer, tolerance: c.tolerance } : { ...q, rule: c.action };
    }),
  }));
}

/** Marks every finished attempt again, in groups so that a large test does not fill the memory. */
export async function remarkTest(tx: Tx, testId: string) {
  // Waits for attempts that are being marked now, and holds back new ones until this is done.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${testId}, 0))`);
  const key = await currentKey(tx, testId);
  let last = "00000000-0000-0000-0000-000000000000";
  let total = 0;
  for (;;) {
    const ids = (await tx.select({ id: attempts.id }).from(attempts).where(and(eq(attempts.testId, testId), eq(attempts.status, "submitted"), gt(attempts.id, last))).orderBy(asc(attempts.id)).limit(250)).map((a) => a.id);
    if (!ids.length) return total;
    const answers = new Map(ids.map((id) => [id, new Map<string, string[]>()]));
    for (const a of await tx.select({ id: attemptAnswers.attemptId, q: attemptAnswers.questionId, r: attemptAnswers.response }).from(attemptAnswers).where(inArray(attemptAnswers.attemptId, ids))) answers.get(a.id)!.set(a.q, a.r);
    const rows = JSON.stringify(ids.map((id) => ({ id, ...markPaper(key, answers.get(id)!) })));
    await tx.execute(sql`update attempts a set marked = v.marked, breakdown = v.breakdown, score = v.score, max_score = v."maxScore"
      from jsonb_to_recordset(${rows}::text::jsonb) as v(id uuid, marked jsonb, breakdown jsonb, score float8, "maxScore" float8) where a.id = v.id`);
    last = ids.at(-1)!;
    total += ids.length;
  }
}

export async function markAttempt(tx: Tx, attempt: Pick<Attempt, "id" | "testId">, also: Partial<Attempt> = {}) {
  // Sent together and run in this order: the lock comes before the key is read.
  const [, key, rows] = await Promise.all([
    tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(${attempt.testId}, 0))`),
    currentKey(tx, attempt.testId),
    tx.select({ q: attemptAnswers.questionId, r: attemptAnswers.response }).from(attemptAnswers).where(eq(attemptAnswers.attemptId, attempt.id)),
  ]);
  const result = markPaper(key, new Map(rows.map((r) => [r.q, r.r])));
  await tx.update(attempts).set({ ...also, ...result }).where(eq(attempts.id, attempt.id));
  return result;
}

/** The caller must hold the attempt's row lock. */
export async function finishAttempt(tx: Tx, attempt: Attempt, endedBy: "student" | "time", also: Partial<Attempt> = {}) {
  await tx.insert(attemptEvents).values({ tenantId: attempt.tenantId, attemptId: attempt.id, type: "submitted" });
  return markAttempt(tx, attempt, { ...also, status: "submitted", endedBy, submittedAt: endedBy === "time" ? attempt.deadlineAt : new Date() });
}

/**
 * Submits attempts whose time ran out while the student's device was off.
 * Runs before anyone reads results, so what they see is always complete.
 */
export async function finishExpired(tx: Tx, only: { testId?: string; studentId?: string }) {
  const expired = await tx
    .select().from(attempts)
    .where(and(
      eq(attempts.status, "in_progress"), lt(attempts.deadlineAt, sql`now() - make_interval(secs => ${GRACE_MS / 1000})`),
      only.testId ? eq(attempts.testId, only.testId) : undefined, only.studentId ? eq(attempts.studentId, only.studentId) : undefined,
    ))
    .for("update", { skipLocked: true });
  for (const attempt of expired) await finishAttempt(tx, attempt, "time");
}
