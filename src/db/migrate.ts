import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { env, sqlClient } from "./connect";
import { loadSyllabus } from "./load-syllabus";

/** Creates the two restricted roles, then applies migrations as the owner. */
export async function migrateDatabase(database?: string) {
  const sql = sqlClient("cet_owner", { max: 1, database });
  try {
    for (const [role, password] of [
      ["cet_app", env("DB_APP_PASSWORD")],
      ["cet_platform", env("DB_PLATFORM_PASSWORD")],
    ] as const) {
      const exists = await sql`select 1 from pg_roles where rolname = ${role}`;
      if (!exists.length) await sql.unsafe(`create role ${role} login nosuperuser nobypassrls nocreatedb nocreaterole`);
      const [quoted] = await sql`select quote_literal(${password}) as value`;
      await sql.unsafe(`alter role ${role} password ${quoted!.value}`);
    }
    await migrate(drizzle(sql), { migrationsFolder: "src/db/migrations" });
    await loadSyllabus(sql);
  } finally {
    await sql.end();
  }
}
