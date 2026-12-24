import { startAttempt, startInput } from "@/features/tests/attempts";
import { parse } from "@/lib/action";
import { studentCall } from "@/lib/api";
import { renewSession } from "@/lib/auth/service";
import { setUserCookie, userCookie } from "@/lib/auth/session";

export const POST = (request: Request) =>
  studentCall("start", request, async (session, body) => {
    const result = await startAttempt(session.actor, parse(startInput, body));
    if (result.kind === "other_device") return Response.json(result);
    // The longest test is 10 hours, so a sign-in from the last hour is long enough already.
    if (session.expiresAt.getTime() < Date.now() + 11 * 3600_000) {
      const cookie = await userCookie();
      await renewSession(cookie);
      if (cookie) await setUserCookie(cookie);
    }
    // The paper is stored as text already, so it is joined in without reading it again.
    const { paperJson, ...rest } = result;
    return new Response(`${JSON.stringify(rest).slice(0, -1)},"paper":${paperJson}}`, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  });
