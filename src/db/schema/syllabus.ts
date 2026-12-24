import { integer, pgEnum, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { subjects } from "./academics";

// Shared by every college and edited only by the platform admin.

export const level = pgEnum("level", ["I PU", "II PU"]);

export const chapters = pgTable(
  "chapters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectId: text("subject_id").notNull().references(() => subjects.id),
    level: level("level").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [unique("chapters_name").on(t.subjectId, t.level, t.name), unique("chapters_id_subject").on(t.id, t.subjectId)],
);

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chapterId: uuid("chapter_id").notNull().references(() => chapters.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [unique("topics_name").on(t.chapterId, t.name), unique("topics_id_chapter").on(t.id, t.chapterId)],
);

export const exams = pgTable("exams", { id: text("id").primaryKey(), name: text("name").notNull() });

/** One chapter can belong to several exams, so questions are never duplicated per exam. */
export const examChapters = pgTable(
  "exam_chapters",
  {
    examId: text("exam_id").notNull().references(() => exams.id),
    chapterId: uuid("chapter_id").notNull().references(() => chapters.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.examId, t.chapterId] })],
);
