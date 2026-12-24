import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { withPlatform } from "@/db/platform";
import { aiRuns, plans, tenants } from "@/db/schema";
import type { Scope } from "@/features/questions/scope";
import { UserError } from "@/lib/errors";

// Two limits: what the whole platform may spend in a month, set on the server,
// and how many questions each college's plan allows. Months follow Indian time.

const monthStart = sql`date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`;
export const monthlyBudget = () => { const n = Number(process.env.AI_MONTHLY_BUDGET_USD); return Number.isFinite(n) && n > 0 ? n : 0; };

const spent = sql<number>`coalesce(sum(${aiRuns.costUsd}), 0)::float8`;
/** A run that has shown no result for 15 minutes was cut off, so it no longer uses up questions. Its possible cost still counts. */
const used = sql<number>`coalesce(sum(${aiRuns.questions}) filter (where ${aiRuns.status} = 'done' or (${aiRuns.status} = 'running' and ${aiRuns.at} > now() - interval '15 minutes')), 0)::int`;

export type Allowance = { on: boolean; limit?: number; used: number; budget: number; spent: number };

export async function getAllowance(scope: Scope): Promise<Allowance> {
  const tenantId = scope.area === "college" ? scope.actor.tenantId : null;
  return withPlatform(async (tx) => {
    const [total] = await tx.select({ spent }).from(aiRuns).where(gte(aiRuns.at, monthStart));
    const [own] = await tx.select({ used }).from(aiRuns).where(and(gte(aiRuns.at, monthStart), tenantId ? eq(aiRuns.tenantId, tenantId) : isNull(aiRuns.tenantId)));
    const [plan] = tenantId ? await tx.select({ limit: plans.aiQuestions }).from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).where(eq(tenants.id, tenantId)) : [];
    return { on: monthlyBudget() > 0, limit: plan?.limit, used: own!.used, budget: monthlyBudget(), spent: total!.spent };
  });
}

/** For the platform admin only. */
export const getSpending = () =>
  withPlatform((tx) =>
    tx.select({ college: sql<string>`coalesce(${tenants.name}, 'Shared questions')`, used, spent }).from(aiRuns).leftJoin(tenants, eq(tenants.id, aiRuns.tenantId)).where(gte(aiRuns.at, monthStart)).groupBy(tenants.id, tenants.name).orderBy(sql`3 desc`),
  );

/** Sets the most a run can cost aside before it starts, so that runs at the same moment cannot pass the limit together. */
export async function reserve(scope: Scope, questions: number, mostUsd: number): Promise<string> {
  const tenantId = scope.area === "college" ? scope.actor.tenantId : null;
  const [personId, personName] = scope.area === "college" ? [scope.actor.userId, scope.actor.name] : [scope.actor.adminId, scope.actor.name];
  return withPlatform(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ai_runs'))`);
    if (!monthlyBudget()) throw new UserError("AI drafting is not turned on.");
    const [total] = await tx.select({ spent }).from(aiRuns).where(gte(aiRuns.at, monthStart));
    if (total!.spent + mostUsd > monthlyBudget()) throw new UserError(tenantId ? "AI drafting has reached its limit for this month. Ask the platform admin." : "This could go over the monthly AI budget. Ask for fewer questions, or raise AI_MONTHLY_BUDGET_USD on the server.");
    if (tenantId) {
      const [plan] = await tx.select({ limit: plans.aiQuestions }).from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).where(eq(tenants.id, tenantId));
      const [own] = await tx.select({ used }).from(aiRuns).where(and(gte(aiRuns.at, monthStart), eq(aiRuns.tenantId, tenantId)));
      const left = Math.max(0, plan!.limit - own!.used);
      if (questions > left) throw new UserError(left ? `Your college can draft ${left} more ${left === 1 ? "question" : "questions"} this month. Ask for fewer.` : "Your college has used all its AI questions for this month.");
    }
    const [run] = await tx.insert(aiRuns).values({ tenantId, personId, personName, questions, costUsd: mostUsd }).returning({ id: aiRuns.id });
    return run!.id;
  });
}

export const settle = (id: string, status: "done" | "failed", questions: number, costUsd: number) =>
  withPlatform((tx) => tx.update(aiRuns).set({ status, questions, costUsd }).where(eq(aiRuns.id, id)));
