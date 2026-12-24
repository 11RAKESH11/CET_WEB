import type { Credentials } from "@/features/tenants/service";
import { ForbiddenError, UserError } from "./errors";

export type ActionState = { error?: string; ok?: string; credentials?: Credentials[] };

/** Turns expected problems into a message. Anything else is a bug and reaches the error page. */
export async function attempt(run: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof UserError || e instanceof ForbiddenError) return { error: e.message };
    throw e;
  }
}

export const field = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isId = (value: string | undefined): value is string => !!value && uuid.test(value);
export function idField(form: FormData, name: string, message = "Choose an item from the list.") {
  const value = field(form, name);
  if (!isId(value)) throw new UserError(message);
  return value;
}

export function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UserError(result.error.issues[0]?.message ?? "Check the details and try again.");
  return result.data;
}
