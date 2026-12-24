import { bigserial, boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const tenantStatus = pgEnum("tenant_status", ["active", "suspended"]);
export const actorType = pgEnum("actor_type", ["platform", "user"]);

export const plans = pgTable("plans", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  maxStudents: integer("max_students").notNull(),
  sharedBank: boolean("shared_bank").notNull().default(true),
  /** Questions that AI may draft each month. */
  aiQuestions: integer("ai_questions").notNull().default(0),
  sortOrder: integer("sort_order").notNull(),
});

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  status: tenantStatus("status").notNull().default("active"),
  planId: text("plan_id").notNull().references(() => plans.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformAdmins = pgTable("platform_admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  loginId: text("login_id").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** Shared with the admin's phone app. Empty until two-step sign-in is set up. */
  totpSecret: text("totp_secret"),
  /** The last code used, so that nobody can use it a second time. */
  totpStep: integer("totp_step").notNull().default(0),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

export const platformSessions = pgTable("platform_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id, { onDelete: "cascade" }),
  /** False until the code from the phone was right. Such a session can open nothing. */
  verified: boolean("verified").notNull().default(false),
  /** Offered during setup, and moved to the admin once a code proves that the phone has it. */
  newSecret: text("new_secret"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** Append-only: neither application role may update or delete rows. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenantId: uuid("tenant_id").references(() => tenants.id),
    actorType: actorType("actor_type").notNull(),
    actorId: uuid("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, string | number>>().notNull().default({}),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_tenant_at").on(t.tenantId, t.at)],
);
