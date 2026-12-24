import { doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { subjects } from "./academics";
import { tenants } from "./platform";
import { sourceType } from "./questions";

export const batchKind = pgEnum("batch_kind", ["word", "pdf", "ai"]);
export const batchStatus = pgEnum("batch_status", ["working", "ready", "failed"]);
export const aiRunStatus = pgEnum("ai_run_status", ["running", "done", "failed"]);

/** One question that is still being checked. It may be incomplete, so it is not in the question bank yet. */
export type BatchItem = {
  id: string;
  /** What a person must look at. The question cannot be sent for review until these are cleared. */
  notes: string[];
  chapterId: string;
  topicId: string | null;
  difficulty: "easy" | "medium" | "hard";
  type: "single" | "multiple" | "numerical";
  stem: string;
  options: { id: string; text: string }[];
  correct: string[];
  numericAnswer: string;
  tolerance: string;
  explanation: string;
};

/** Questions read from a Word or PDF file, or drafted by AI. Only the person who made the batch sees it. */
export const questionBatches = pgTable(
  "question_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    createdBy: uuid("created_by").notNull(),
    kind: batchKind("kind").notNull(),
    status: batchStatus("status").notNull(),
    title: text("title").notNull(),
    message: text("message"),
    subjectId: text("subject_id").notNull().references(() => subjects.id),
    sourceType: sourceType("source_type").notNull(),
    sourceDetail: text("source_detail").notNull().default(""),
    items: jsonb("items").$type<BatchItem[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("question_batches_owner").on(t.tenantId, t.createdBy)],
);

/** What AI drafting costs. Colleges can read their own rows and change none. */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    personId: uuid("person_id").notNull(),
    personName: text("person_name").notNull(),
    status: aiRunStatus("status").notNull().default("running"),
    /** Counts towards the college's monthly limit unless the run failed. */
    questions: integer("questions").notNull(),
    /** While running, the most it could cost. Afterwards, what it did cost. */
    costUsd: doublePrecision("cost_usd").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_runs_at").on(t.at), index("ai_runs_tenant_at").on(t.tenantId, t.at)],
);
