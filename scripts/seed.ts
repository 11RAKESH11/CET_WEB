import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { sqlClient } from "@/db/connect";
import { platformAdmins, tenants, users } from "@/db/schema";
import { addClass, addSection, getStructure, startYear } from "@/features/academics/service";
import { addStaff, addStudents, assignTeacher, listStaff } from "@/features/people/service";
import { createTenant } from "@/features/tenants/service";
import type { Actor } from "@/lib/auth/actor";
import { hashPassword } from "@/lib/auth/password";
import { loginUser, readSession } from "@/lib/auth/service";
import { addDemoQuestions } from "./demo-questions";

// Local demo only. Everyone below signs in with this password.
const DEMO_PASSWORD = "demo-pass-2026";

if (process.env.NODE_ENV === "production" || process.env.DB_HOST !== "127.0.0.1") throw new Error("Demo data is for a local database only.");
const owner = sqlClient("cet_owner", { max: 1 });
const db = drizzle(owner);

/** Adds demo questions to each demo college and the shared bank, unless they already have some. */
async function seedQuestions() {
  const [root] = await db.select().from(platformAdmins).where(eq(platformAdmins.loginId, "owner"));
  let added = root ? await addDemoQuestions({ area: "platform", actor: { adminId: root.id, name: root.name } }) : false;
  for (const code of ["demo1", "demo2"]) {
    const [row] = await db.select({ user: users }).from(users).innerJoin(tenants, eq(tenants.id, users.tenantId)).where(and(eq(tenants.code, code), eq(users.loginId, "phy1")));
    if (!row) continue;
    const { id, tenantId, name, loginId, role } = row.user;
    if (await addDemoQuestions({ area: "college", actor: { userId: id, tenantId, name, loginId, role } })) added = true;
  }
  console.log(added ? "Added demo questions." : "Demo questions are already there.");
}

const [existing] = await owner`select (select count(*) from tenants) + (select count(*) from platform_admins) as n`;
if (Number(existing!.n) > 0) {
  console.log("The database already has colleges. No college was added.");
  await seedQuestions();
  process.exit(0);
}

const passwordHash = await hashPassword(DEMO_PASSWORD);
const [root] = await db.insert(platformAdmins).values({ loginId: "owner", name: "Platform Owner", passwordHash }).returning();
const platform = { adminId: root!.id, name: root!.name };

async function college(name: string, code: string, planId: string, prefix: string, students: string[]) {
  const { credentials } = await createTenant(platform, { name, code, planId, adminName: `${name} Office`, adminLoginId: "admin" });
  const admin: Actor = (await readSession(await loginUser({ code, loginId: "admin", password: credentials.password })))!.actor;
  await startYear(admin, "2026-27");
  await addClass(admin, "II PU Science");
  const classId = (await getStructure(admin)).classes[0]!.id;
  for (const s of ["A", "B"]) await addSection(admin, classId, s);
  const { sections } = await getStructure(admin);
  await addStaff(admin, { name: "Meera Kulkarni", loginId: "phy1", role: "teacher" });
  const teacher = (await listStaff(admin)).find((s) => s.loginId === "phy1")!;
  await assignTeacher(admin, { teacherId: teacher.id, sectionId: sections[0]!.id, subjectId: "physics" });
  await addStudents(admin, students.map((n, i) => ({ name: n, loginId: `${prefix}${String(i + 1).padStart(3, "0")}`, sectionId: sections[i % 2]!.id })));
}
await college("Demo PU College One", "demo1", "basic", "26a", ["Aarav Shetty", "Diya Hegde", "Kiran Gowda", "Nisha Patil", "Rohan Bhat", "Sneha Naik"]);
await college("Demo PU College Two", "demo2", "pilot", "26b", ["Ananya Rao", "Farhan Khan", "Lakshmi Murthy", "Vikram Joshi"]);
await db.update(users).set({ passwordHash, mustChangePassword: false });
await seedQuestions();
console.log("Added two demo colleges. The sign-in details are in README.md; the password is DEMO_PASSWORD in scripts/seed.ts.");
process.exit(0);
