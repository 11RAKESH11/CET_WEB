import "server-only";
import { UserError } from "@/lib/errors";
import { scopeFor } from "./current-scope";
import { questionTemplate } from "./import";
import type { Area } from "./labels";

export async function templateResponse(area: Area, request: Request) {
  const scope = await scopeFor(area);
  const subject = new URL(request.url).searchParams.get("subject") ?? "";
  try {
    const file = await questionTemplate(scope, subject);
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${subject}-questions-template.xlsx"`,
      },
    });
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: 404 });
    throw e;
  }
}
