import { saveAnswers, saveInput } from "@/features/tests/attempts";
import { isId, parse } from "@/lib/action";
import { studentCall } from "@/lib/api";

/** Saves answers, and submits when `submit` is true. */
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  studentCall("answers", request, async ({ actor }, body) => {
    const { id } = await params;
    const submit = (body as { submit?: unknown } | null)?.submit === true;
    const result = isId(id) ? await saveAnswers(actor, id, parse(saveInput, body), submit) : undefined;
    if (!result) return Response.json({ error: "This attempt belongs to another student. Sign in with your own details." }, { status: 404 });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  });
