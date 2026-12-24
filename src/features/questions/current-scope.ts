import "server-only";
import { requirePlatform, requireUser } from "@/lib/auth/session";
import type { Area } from "./labels";
import type { Scope } from "./scope";

/** The page says which bank it shows. The session decides whether that is allowed. */
export async function scopeFor(area: Area): Promise<Scope> {
  if (area === "platform") return { area, actor: await requirePlatform() };
  return { area: "college", actor: (await requireUser("college_admin", "teacher")).actor };
}
