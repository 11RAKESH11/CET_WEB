import { studentTemplate } from "@/features/people/import";
import { requireUser } from "@/lib/auth/session";

export async function GET() {
  await requireUser("college_admin");
  return new Response(new Uint8Array(await studentTemplate()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="students-template.xlsx"',
    },
  });
}
