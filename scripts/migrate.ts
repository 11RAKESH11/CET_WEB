import { migrateDatabase } from "@/db/migrate";

await migrateDatabase();
console.log("Database is up to date.");
