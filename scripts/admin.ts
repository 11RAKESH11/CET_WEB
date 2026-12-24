import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { sqlClient } from "@/db/connect";
import { platformAdmins, platformSessions } from "@/db/schema";
import { loginIdField } from "@/features/people/fields";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";

// Adds a platform admin, or lets one back in who lost the password or the phone.
// It needs access to the server itself, so nobody can do this through the website.

const [command, rawId = "", name = ""] = process.argv.slice(2);
const loginId = loginIdField.safeParse(rawId);
if (!loginId.success || !["add", "reset"].includes(command ?? "") || (command === "add" && name.trim().length < 2)) {
  console.error('Use one of these:\n  npm run admin -- add <login ID> "<full name>"\n  npm run admin -- reset <login ID>');
  process.exit(1);
}
const owner = sqlClient("cet_owner", { max: 1 });
const db = drizzle(owner);
const password = `${temporaryPassword()}-${temporaryPassword()}`;
const passwordHash = await hashPassword(password);
const [found] = await db.select().from(platformAdmins).where(eq(platformAdmins.loginId, loginId.data));
if (command === "add" ? found : !found) {
  console.error(command === "add" ? "This login ID is already in use." : "There is no platform admin with this login ID.");
  process.exit(1);
}
if (found) {
  await db.update(platformAdmins).set({ passwordHash, totpSecret: null, totpStep: 0, failedLogins: 0, lockedUntil: null }).where(eq(platformAdmins.id, found.id));
  await db.delete(platformSessions).where(eq(platformSessions.adminId, found.id));
} else await db.insert(platformAdmins).values({ loginId: loginId.data, name: name.trim(), passwordHash });
await owner.end();
console.log(`Login ID: ${loginId.data}\nPassword: ${password}\n\nKeep the password in a password manager. It is not shown again.\nSign in at /platform/login now: the first sign-in connects the phone.`);
