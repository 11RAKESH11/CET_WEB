import { sqlClient } from "@/db/connect";
import { migrateDatabase } from "@/db/migrate";

/** A fresh cet_test database for every run. */
export default async function setup() {
  if (process.env.DB_NAME !== "cet_test") throw new Error("Refusing to run: tests must use cet_test.");
  const sql = sqlClient("cet_owner", { max: 1, database: "cet" });
  await sql.unsafe("drop database if exists cet_test with (force)");
  await sql.unsafe("create database cet_test");
  await sql.end();
  await migrateDatabase();
}
