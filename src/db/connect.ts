import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Role = "cet_owner" | "cet_app" | "cet_platform";
const passwordVar = { cet_owner: "DB_OWNER_PASSWORD", cet_app: "DB_APP_PASSWORD", cet_platform: "DB_PLATFORM_PASSWORD" } as const;

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

export function sqlClient(role: Role, options: { max?: number; database?: string } = {}) {
  return postgres({
    host: env("DB_HOST"),
    port: Number(env("DB_PORT")),
    database: options.database ?? env("DB_NAME"),
    username: role,
    password: env(passwordVar[role]),
    max: options.max ?? 10,
    onnotice: () => {},
  });
}

export function connect(role: "cet_app" | "cet_platform") {
  // Next.js reloads modules in development; keep one pool per role.
  const cache = globalThis as unknown as Record<string, ReturnType<typeof create> | undefined>;
  const create = () => drizzle(sqlClient(role, { max: role === "cet_app" ? 14 : 4 }), { schema });
  return (cache[`db:${role}`] ??= create());
}

export type Tx = Parameters<Parameters<ReturnType<typeof connect>["transaction"]>[0]>[0];
