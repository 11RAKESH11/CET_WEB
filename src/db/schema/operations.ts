import { boolean, date, foreignKey, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { users } from "./people";
import { tenants } from "./platform";

export const collegeSettings = pgTable("college_settings", {
  tenantId: uuid("tenant_id").primaryKey().references(() => tenants.id),
  /** Students without recorded consent cannot start a test. */
  consentRequired: boolean("consent_required").notNull().default(false),
});

/** That a signed form exists. The form itself, with the guardian's name, stays with the college. */
export const guardianConsents = pgTable(
  "guardian_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    studentId: uuid("student_id").notNull(),
    signedOn: date("signed_on").notNull(),
    recordedBy: text("recorded_by").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("guardian_consents_student").on(t.tenantId, t.studentId),
    foreignKey({ columns: [t.tenantId, t.studentId], foreignColumns: [users.tenantId, users.id], name: "guardian_consents_student_fk" }),
  ],
);

/** Server errors, counted by kind. Never holds the values that a person typed. */
export const appErrors = pgTable("app_errors", {
  fingerprint: text("fingerprint").primaryKey(),
  route: text("route").notNull(),
  message: text("message").notNull(),
  total: integer("total").notNull(),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row, written every few minutes by deploy/db/backup.sh. */
export const backupStatus = pgTable("backup_status", {
  id: integer("id").primaryKey(),
  lastBackupAt: timestamp("last_backup_at", { withTimezone: true }),
  /** Whether changes since that backup are reaching the backup storage. */
  archiving: boolean("archiving").notNull(),
  diskFreePercent: integer("disk_free_percent").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
});
