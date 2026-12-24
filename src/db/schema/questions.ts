import { boolean, customType, doublePrecision, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { subjects } from "./academics";
import { tenants } from "./platform";
import { chapters, topics } from "./syllabus";

// tenant_id NULL means the shared bank: only the platform admin writes it, and
// colleges can read its approved questions if their plan allows.
// Foreign keys come in pairs: the plain one checks shared rows, and the one
// with tenant_id stops a college's row from pointing outside the college.

export const questionType = pgEnum("question_type", ["single", "multiple", "numerical"]);
export const difficulty = pgEnum("difficulty", ["easy", "medium", "hard"]);
export const versionStatus = pgEnum("version_status", ["draft", "in_review", "changes_requested", "approved"]);
export const sourceType = pgEnum("source_type", ["original", "commissioned", "open_licence", "official_paper", "other", "ai_draft"]);

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    subjectId: text("subject_id").notNull().references(() => subjects.id),
    chapterId: uuid("chapter_id").notNull(),
    topicId: uuid("topic_id"),
    difficulty: difficulty("difficulty").notNull(),
    sourceType: sourceType("source_type").notNull(),
    sourceDetail: text("source_detail").notNull().default(""),
    /** A named person said this may be used: by their college, or commercially for the shared bank. */
    rightsConfirmedBy: text("rights_confirmed_by"),
    /** The newest version, whatever its state. */
    latestVersionId: uuid("latest_version_id"),
    /** The approved version that tests may use. Database rules require confirmed rights. */
    liveVersionId: uuid("live_version_id"),
    /** Finds repeats during import. */
    fingerprint: text("fingerprint").notNull(),
    archived: boolean("archived").notNull().default(false),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.chapterId, t.subjectId], foreignColumns: [chapters.id, chapters.subjectId], name: "questions_chapter_fk" }),
    foreignKey({ columns: [t.topicId, t.chapterId], foreignColumns: [topics.id, topics.chapterId], name: "questions_topic_fk" }),
    unique("questions_tenant_id").on(t.tenantId, t.id),
    index("questions_tenant_chapter").on(t.tenantId, t.chapterId),
    index("questions_fingerprint").on(t.tenantId, t.fingerprint),
  ],
);

/** Approved versions never change (database trigger), so old results stay correct. */
export const questionVersions = pgTable(
  "question_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id"),
    questionId: uuid("question_id").notNull(),
    number: integer("number").notNull(),
    /** Goes up on every save, so nobody approves text they have not seen. */
    revision: integer("revision").notNull().default(1),
    type: questionType("type").notNull(),
    status: versionStatus("status").notNull(),
    authorId: uuid("author_id").notNull(),
    authorName: text("author_name").notNull(),
    reviewerName: text("reviewer_name"),
    reviewNote: text("review_note"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.questionId], foreignColumns: [questions.id], name: "question_versions_question_fk" }).onDelete("cascade"),
    foreignKey({ columns: [t.tenantId, t.questionId], foreignColumns: [questions.tenantId, questions.id], name: "question_versions_tenant_fk" }).onDelete("cascade"),
    unique("question_versions_tenant_id").on(t.tenantId, t.id),
    unique("question_versions_number").on(t.questionId, t.number),
    index("question_versions_status").on(t.tenantId, t.status),
  ],
);

export type Option = { id: string; text: string };

/** What a student may see. One row per language. */
export const questionTexts = pgTable(
  "question_texts",
  {
    versionId: uuid("version_id").notNull(),
    lang: text("lang").notNull().default("en"),
    tenantId: uuid("tenant_id"),
    stem: text("stem").notNull(),
    options: jsonb("options").$type<Option[]>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.lang] }),
    foreignKey({ columns: [t.versionId], foreignColumns: [questionVersions.id], name: "question_texts_version_fk" }).onDelete("cascade"),
    foreignKey({ columns: [t.tenantId, t.versionId], foreignColumns: [questionVersions.tenantId, questionVersions.id], name: "question_texts_tenant_fk" }).onDelete("cascade"),
  ],
);

/** Answers and explanations. Code that serves a running test must never read this table. */
export const answerKeys = pgTable(
  "answer_keys",
  {
    versionId: uuid("version_id").primaryKey(),
    tenantId: uuid("tenant_id"),
    correctOptions: jsonb("correct_options").$type<string[]>().notNull(),
    numericAnswer: doublePrecision("numeric_answer"),
    tolerance: doublePrecision("tolerance").notNull().default(0),
    /** Keyed by language. */
    explanation: jsonb("explanation").$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [
    foreignKey({ columns: [t.versionId], foreignColumns: [questionVersions.id], name: "answer_keys_version_fk" }).onDelete("cascade"),
    foreignKey({ columns: [t.tenantId, t.versionId], foreignColumns: [questionVersions.tenantId, questionVersions.id], name: "answer_keys_tenant_fk" }).onDelete("cascade"),
  ],
);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const media = pgTable("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").references(() => tenants.id),
  contentType: text("content_type").notNull(),
  bytes: bytea("bytes").notNull(),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
