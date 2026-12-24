import { sql } from "drizzle-orm";
import { boolean, foreignKey, index, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenants } from "./platform";
import { users } from "./people";

// Every foreign key between tenant tables includes tenant_id, so a row can
// never point at another college's data even if application code is wrong.

/** Shared reference data, the same for every college. */
export const subjects = pgTable("subjects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const academicYears = pgTable(
  "academic_years",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
    name: text("name").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
  },
  (t) => [
    unique("academic_years_tenant_id").on(t.tenantId, t.id),
    unique("academic_years_tenant_name").on(t.tenantId, t.name),
    uniqueIndex("academic_years_one_current").on(t.tenantId).where(sql`${t.isCurrent}`),
  ],
);

export const classes = pgTable(
  "classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    yearId: uuid("year_id").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.yearId], foreignColumns: [academicYears.tenantId, academicYears.id], name: "classes_year_fk" }),
    unique("classes_tenant_id_year").on(t.tenantId, t.id, t.yearId),
    unique("classes_year_name").on(t.tenantId, t.yearId, t.name),
  ],
);

export const sections = pgTable(
  "sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    yearId: uuid("year_id").notNull(),
    classId: uuid("class_id").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.classId, t.yearId], foreignColumns: [classes.tenantId, classes.id, classes.yearId], name: "sections_class_fk" }),
    unique("sections_tenant_id").on(t.tenantId, t.id),
    unique("sections_tenant_id_year").on(t.tenantId, t.id, t.yearId),
    unique("sections_class_name").on(t.tenantId, t.classId, t.name),
  ],
);

export const enrolments = pgTable(
  "enrolments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    yearId: uuid("year_id").notNull(),
    studentId: uuid("student_id").notNull(),
    sectionId: uuid("section_id").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.studentId], foreignColumns: [users.tenantId, users.id], name: "enrolments_student_fk" }),
    foreignKey({ columns: [t.tenantId, t.sectionId, t.yearId], foreignColumns: [sections.tenantId, sections.id, sections.yearId], name: "enrolments_section_fk" }),
    unique("enrolments_one_section_per_year").on(t.tenantId, t.studentId, t.yearId),
    index("enrolments_section").on(t.tenantId, t.sectionId),
  ],
);

export const teacherAssignments = pgTable(
  "teacher_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    teacherId: uuid("teacher_id").notNull(),
    sectionId: uuid("section_id").notNull(),
    subjectId: text("subject_id").notNull().references(() => subjects.id),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.teacherId], foreignColumns: [users.tenantId, users.id], name: "teacher_assignments_teacher_fk" }),
    foreignKey({ columns: [t.tenantId, t.sectionId], foreignColumns: [sections.tenantId, sections.id], name: "teacher_assignments_section_fk" }),
    unique("teacher_assignments_once").on(t.tenantId, t.teacherId, t.sectionId, t.subjectId),
    index("teacher_assignments_section").on(t.tenantId, t.sectionId),
  ],
);
