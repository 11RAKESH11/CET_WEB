import { loadEnvFile } from "node:process";

// Imported first by the test helpers. Unit tests set cet_test in vitest.config.ts; browser tests use cet_e2e. Never the demo database.
if (!process.env.VITEST) {
  loadEnvFile(".env");
  process.env.DB_NAME = "cet_e2e";
}
