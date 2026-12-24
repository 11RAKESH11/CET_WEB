import { defineConfig } from "@playwright/test";

// Uses the Microsoft Edge that comes with Windows, and its own cet_e2e database.
// Run `npm run build` first: these tests check the production build.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 2,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: { baseURL: "http://localhost:3101", channel: "msedge", screenshot: "only-on-failure", actionTimeout: 15_000 },
  projects: [
    { name: "laptop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true } },
  ],
  webServer: [{
    // Stands in for the AI service, so these tests cost nothing.
    command: "npx tsx tests/fake-ai.ts --port 3199",
    url: "http://127.0.0.1:3199",
  }, {
    command: "npx tsx --env-file=.env scripts/e2e-db.ts && npx tsx --env-file=.env scripts/seed.ts && npx next start -p 3101",
    url: "http://localhost:3101/login",
    env: { DB_NAME: "cet_e2e", ANTHROPIC_BASE_URL: "http://127.0.0.1:3199", ANTHROPIC_API_KEY: "test-only", AI_MONTHLY_BUDGET_USD: "100" },
    timeout: 120_000,
  }],
});
