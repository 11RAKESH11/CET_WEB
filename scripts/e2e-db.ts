import { sqlClient } from "@/db/connect";
import { migrateDatabase } from "@/db/migrate";

if (process.env.DB_NAME !== "cet_e2e") throw new Error("Refusing to run: browser tests must use cet_e2e.");
const sql = sqlClient("cet_owner", { max: 1, database: "cet" });
await sql.unsafe("drop database if exists cet_e2e with (force)");
await sql.unsafe("create database cet_e2e");
await sql.end();
await migrateDatabase();
