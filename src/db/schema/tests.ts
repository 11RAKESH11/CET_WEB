import { sql } from "drizzle-orm";
import { bigserial, boolean, doublePrecision, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sections, subjects } from "./academics";
import { tenants } from "./platform";
import { users } from "./people";
import { questions, questionType, questionVersions } from "./questions";

export const testMode = pgEnum("test_mode", ["practice", "strict"]);
export const testStatus = pgEnum("test_status", ["draft", "published"]);
export const attemptStatus = pgEnum("attempt_status", ["in_progress", "submitted"]);

export type TemplateSection = {
  name: string; subjectId: string | null; type: "single" | "multiple" | "numerical" | null; count: number;
  correct: number; wrong: number; partial: boolean; maxAnswers: number | null;
};

/** Shared exam patterns, one per exam and year. Only the platform admin edits them. */
export const examTemplates = pgTable("exam_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  year: integer("year").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  sections: jsonb("sections").$type<TemplateSection[]>().notNull(),
  /** True once someone has compared it with the official bulletin. */
  verified: boolean("verified").notNull().default(false),
}, (t) => [unique("exam_templates_name_year").on(t.name, t.year)]);

export const tests = pgTable("tests", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  title: text("title").notNull(),
  instructions: text("instructions").notNull().default(""),
  mode: testMode("mode").notNull(),
  status: testStatus("status").notNull().default("draft"),
  durationMinutes: integer("duration_minutes").notNull(),
  shuffleQuestions: boolean("shuffle_questions").notNull().default(false),
  shuffleOptions: boolean("shuffle_options").notNull().default(false),
  /** The invigilator reads this out. Empty means none. */
  accessCode: text("access_code").notNull().default(""),
  createdBy: uuid("created_by").notNull(),
  authorName: text("author_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  resultsReleasedAt: timestamp("results_released_at", { withTimezone: true }),
}, (t) => [
  unique("tests_tenant_id").on(t.tenantId, t.id),
  foreignKey({ columns: [t.tenantId, t.createdBy], foreignColumns: [users.tenantId, users.id], name: "tests_author_fk" }),
]);

export const testSections = pgTable("test_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  testId: uuid("test_id").notNull(),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  subjectId: text("subject_id").references(() => subjects.id),
  type: questionType("type"),
  targetCount: integer("target_count").notNull(),
  correct: doublePrecision("marks_correct").notNull(),
  /** Marks taken away, as a positive number. */
  wrong: doublePrecision("marks_wrong").notNull(),
  /** Multiple correct only: 1 mark per right option chosen, if no wrong option is chosen. */
  partial: boolean("partial").notNull().default(false),
  maxAnswers: integer("max_answers"),
}, (t) => [
  unique("test_sections_tenant_id").on(t.tenantId, t.testId, t.id),
  foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "test_sections_test_fk" }).onDelete("cascade"),
]);

export const testQuestions = pgTable("test_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  testId: uuid("test_id").notNull(),
  sectionId: uuid("section_id").notNull(),
  // May be a shared-bank question, so this link has no tenant_id. Reads still go through row-level security.
  questionId: uuid("question_id").notNull().references(() => questions.id),
  /** Set when the test is published. */
  versionId: uuid("version_id").references(() => questionVersions.id),
  position: bigserial("position", { mode: "number" }).notNull(),
}, (t) => [
  unique("test_questions_tenant_id").on(t.tenantId, t.id),
  unique("test_questions_once").on(t.testId, t.questionId),
  foreignKey({ columns: [t.tenantId, t.testId, t.sectionId], foreignColumns: [testSections.tenantId, testSections.testId, testSections.id], name: "test_questions_section_fk" }).onDelete("cascade"),
]);

export const testAssignments = pgTable("test_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  testId: uuid("test_id").notNull(),
  sectionId: uuid("section_id").notNull(),
  opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
  closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
}, (t) => [
  unique("test_assignments_once").on(t.tenantId, t.testId, t.sectionId),
  index("test_assignments_section").on(t.tenantId, t.sectionId),
  foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "test_assignments_test_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.tenantId, t.sectionId], foreignColumns: [sections.tenantId, sections.id], name: "test_assignments_section_fk" }),
]);

/** What students receive. Frozen at publishing and free of answers. */
export type PaperQuestion = { id: string; type: "single" | "multiple" | "numerical"; stem: string; options: { id: string; text: string }[] };
export type PaperSection = { id: string; name: string; correct: number; wrong: number; partial: boolean; maxAnswers: number | null; questions: PaperQuestion[] };
export type Paper = { title: string; instructions: string; durationMinutes: number; mode: "practice" | "strict"; shuffleQuestions: boolean; shuffleOptions: boolean; sections: PaperSection[] };

export const publishedPapers = pgTable("published_papers", {
  testId: uuid("test_id").primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  paper: jsonb("paper").$type<Paper>().notNull(),
}, (t) => [foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "published_papers_test_fk" }).onDelete("cascade")]);

export type KeyQuestion = { id: string; type: "single" | "multiple" | "numerical"; correct: string[]; answer: number | null; tolerance: number;
  /** Frozen with the paper, for solutions and reports. */
  subject: string; chapter: string; explanation: string;
  /** Set by a correction. "everyone": full marks for all. "cancel": taken out of the test. */
  rule?: "everyone" | "cancel";
};
export type KeySection = Omit<PaperSection, "questions" | "name"> & { questions: KeyQuestion[] };

/** Used only for marking. Never sent to a student's device. */
export const paperKeys = pgTable("paper_keys", {
  testId: uuid("test_id").primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  sections: jsonb("sections").$type<KeySection[]>().notNull(),
}, (t) => [foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "paper_keys_test_fk" }).onDelete("cascade")]);

/** Corrections after publishing. Rows are only added, so the first key and every change stay on record. The newest row for a question counts. */
export const keyChanges = pgTable("key_changes", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  testId: uuid("test_id").notNull(),
  questionId: uuid("question_id").notNull(),
  action: text("action").$type<"key" | "everyone" | "cancel">().notNull(),
  correct: jsonb("correct").$type<string[]>().notNull(),
  answer: doublePrecision("answer"),
  tolerance: doublePrecision("tolerance").notNull().default(0),
  reason: text("reason").notNull(),
  personName: text("person_name").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("key_changes_test").on(t.tenantId, t.testId),
  foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "key_changes_test_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.tenantId, t.questionId], foreignColumns: [testQuestions.tenantId, testQuestions.id], name: "key_changes_question_fk" }).onDelete("cascade"),
]);

export type Marked = { status: "correct" | "partial" | "wrong" | "blank" | "given" | "cancelled"; marks: number };
/** One attempt's totals for one chapter. Reports add these up. */
export type ChapterMarks = { subject: string; chapter: string; right: number; wrong: number; blank: number };

export const attempts = pgTable("attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  testId: uuid("test_id").notNull(),
  studentId: uuid("student_id").notNull(),
  number: integer("number").notNull(),
  status: attemptStatus("status").notNull().default("in_progress"),
  /** Decides this student's question order. */
  seed: integer("seed").notNull(),
  /** The one browser that may save answers. */
  device: text("device").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  /** Set by the server. The student's clock is never trusted. */
  deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  endedBy: text("ended_by").$type<"student" | "time">(),
  score: doublePrecision("score"),
  maxScore: doublePrecision("max_score"),
  marked: jsonb("marked").$type<Record<string, Marked>>(),
  breakdown: jsonb("breakdown").$type<ChapterMarks[]>(),
  /** Given by the teacher. Counts on top of the usual end, even past the closing time. */
  extraMinutes: integer("extra_minutes").notNull().default(0),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("attempts_tenant_id").on(t.tenantId, t.id),
  unique("attempts_number").on(t.tenantId, t.testId, t.studentId, t.number),
  uniqueIndex("attempts_one_open").on(t.tenantId, t.testId, t.studentId).where(sql`${t.status} = 'in_progress'`),
  index("attempts_student").on(t.tenantId, t.studentId),
  foreignKey({ columns: [t.tenantId, t.testId], foreignColumns: [tests.tenantId, tests.id], name: "attempts_test_fk" }),
  foreignKey({ columns: [t.tenantId, t.studentId], foreignColumns: [users.tenantId, users.id], name: "attempts_student_fk" }),
]);

export const attemptAnswers = pgTable("attempt_answers", {
  attemptId: uuid("attempt_id").notNull(),
  questionId: uuid("question_id").notNull(),
  tenantId: uuid("tenant_id").notNull(),
  /** Option IDs, or one number as typed. Empty means not answered. */
  response: jsonb("response").$type<string[]>().notNull(),
  forReview: boolean("for_review").notNull(),
  /** Rises with each change on the device. A save with a lower number is ignored. */
  seq: integer("seq").notNull(),
  timeMs: integer("time_ms").notNull(),
}, (t) => [
  primaryKey({ columns: [t.attemptId, t.questionId] }),
  foreignKey({ columns: [t.tenantId, t.attemptId], foreignColumns: [attempts.tenantId, attempts.id], name: "attempt_answers_attempt_fk" }).onDelete("cascade"),
  foreignKey({ columns: [t.tenantId, t.questionId], foreignColumns: [testQuestions.tenantId, testQuestions.id], name: "attempt_answers_question_fk" }),
]);

export type SavedAnswer = { q: string; r: string[]; m: boolean; s: number; t: number };
export type EventType = "started" | "resumed" | "device_switched" | "tab_hidden" | "fullscreen_left" | "late_answers" | "old_device_answers" | "late_accepted" | "submitted" | "extra_time" | "reopened";

export const attemptEvents = pgTable("attempt_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  attemptId: uuid("attempt_id").notNull(),
  type: text("type").$type<EventType>().notNull(),
  answers: jsonb("answers").$type<SavedAnswer[]>(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("attempt_events_attempt").on(t.tenantId, t.attemptId),
  foreignKey({ columns: [t.tenantId, t.attemptId], foreignColumns: [attempts.tenantId, attempts.id], name: "attempt_events_attempt_fk" }).onDelete("cascade"),
]);
