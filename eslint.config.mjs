import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
  {
    // Tenant data is reachable only through withTenant() / withPlatform().
    files: ["src/**"],
    ignores: ["src/db/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "postgres", message: "Use withTenant() or withPlatform()." }], patterns: [{ group: ["**/db/connect"], message: "Use withTenant() or withPlatform()." }] }],
    },
  },
];
export default config;
