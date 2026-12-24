import { defineConfig } from "vitest/config";
import path from "node:path";
import { loadEnvFile } from "node:process";

loadEnvFile(".env");
process.env.DB_NAME = "cet_test"; // never the development database

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src") } },
  test: { include: ["tests/unit/**/*.test.ts"], globalSetup: "tests/unit/global-setup.ts", testTimeout: 20000 },
});
