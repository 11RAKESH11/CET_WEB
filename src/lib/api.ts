import "server-only";
import { currentSession } from "@/lib/auth/session";
import type { SessionInfo } from "@/lib/auth/service";
import { ForbiddenError, UserError } from "@/lib/errors";
import { Gate } from "@/lib/gate";

const MAX_BODY = 300_000;
// Starting has its own line, so a rush of starts cannot hold up answers that are being saved.
// The waits end before the browser gives up at 15 seconds. Together they fit the database connections.
const gates = { start: new Gate(4, 8000), answers: new Gate(6, 10_000) };
const fail = (status: number, error: string) => Response.json({ error }, { status });

/** For routes the exam screen calls. They stay the same across releases, unlike server actions, so a release cannot break a running test. */
export async function studentCall(gate: keyof typeof gates, request: Request, run: (session: SessionInfo, body: unknown) => Promise<Response>): Promise<Response> {
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || !request.headers.get("content-type")?.startsWith("application/json")) return fail(403, "This request was blocked.");
  const text = await request.text();
  if (text.length > MAX_BODY) return fail(413, "Too much data was sent.");
  return (await gates[gate].pass(request.signal, () => answer(text, run))) ?? Response.json({ error: "The site is very busy." }, { status: 503, headers: { "Retry-After": "2" } });
}

async function answer(text: string, run: (session: SessionInfo, body: unknown) => Promise<Response>): Promise<Response> {
  const session = await currentSession();
  if (!session || session.mustChangePassword) return fail(401, "Sign in again.");
  try {
    return await run(session, JSON.parse(text));
  } catch (e) {
    if (e instanceof UserError || e instanceof SyntaxError) return fail(400, e instanceof UserError ? e.message : "This request was not understood.");
    if (e instanceof ForbiddenError) return fail(403, e.message);
    throw e;
  }
}
