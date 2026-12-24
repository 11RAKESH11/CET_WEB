import { marksWorkbook } from "@/features/tests/export";
import { getMarks } from "@/features/tests/results";
import { isId } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireUser("college_admin", "teacher");
  const { id } = await params;
  const data = isId(id) ? await getMarks(actor, id).catch((e: unknown) => { if (e instanceof UserError) return undefined; throw e; }) : undefined;
  if (!data) return new Response("Not found", { status: 404 });
  const name = `${data.test.title} marks.xlsx`;
  return new Response(new Uint8Array(await marksWorkbook(data)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="marks.xlsx"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`, "Cache-Control": "no-store" },
  });
}
