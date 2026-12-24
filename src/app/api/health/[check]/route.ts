import { checks } from "@/features/system/service";

/** Says only ok or not ok. The reason is on the platform's System page. */
export async function GET(_: Request, { params }: { params: Promise<{ check: string }> }) {
  const { check } = await params;
  const run = Object.hasOwn(checks, check) ? checks[check] : undefined;
  if (!run) return new Response("not found", { status: 404 });
  const ok = await Promise.race([run().catch(() => false), new Promise<boolean>((done) => setTimeout(() => done(false), 5000))]);
  return new Response(ok ? "ok" : "not ok", { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
