import { readImage } from "@/features/questions/service";
import { isId } from "@/lib/action";
import { currentPlatform, currentSession } from "@/lib/auth/session";

/** Pictures need a sign-in, and database rules hide other colleges' pictures. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const missing = () => new Response("Not found", { status: 404 });
  if (!isId(id)) return missing();
  const session = await currentSession();
  let image = session && (await readImage({ tenantId: session.actor.tenantId }, id));
  if (!image && (await currentPlatform())) image = await readImage("platform", id);
  if (!image) return missing();
  return new Response(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.contentType, "Cache-Control": "private, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'" },
  });
}
