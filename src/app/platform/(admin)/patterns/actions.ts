"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { saveTemplate, templateInput } from "@/features/tests/service";
import { attempt, isId, parse, type ActionState } from "@/lib/action";
import { requirePlatform } from "@/lib/auth/session";

export async function savePattern(id: string | null, raw: unknown): Promise<ActionState> {
  const actor = await requirePlatform();
  const result = await attempt(async () => { await saveTemplate(actor, id && isId(id) ? id : null, parse(templateInput, raw)); return {}; });
  if (result.error) return result;
  revalidatePath("/platform/patterns", "layout");
  redirect("/platform/patterns");
}
