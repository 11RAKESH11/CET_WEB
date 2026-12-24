import { and, eq, max } from "drizzle-orm";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/errors";
import { withPlatform } from "@/db/platform";
import { chapters, examChapters, exams, topics } from "@/db/schema";
import { logPlatformAction } from "@/features/audit/service";
import type { Tx } from "@/db/tenant";
import type { PlatformActor } from "@/lib/auth/actor";
import { UserError } from "@/lib/errors";

const tidy = (raw: string) => {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name || name.length > 100) throw new UserError("Enter a name of 1 to 100 characters.");
  return name;
};

async function change(actor: PlatformActor, action: string, name: string, run: (tx: Tx) => Promise<unknown>) {
  try {
    await withPlatform(async (tx) => {
      await run(tx);
      await logPlatformAction(tx, actor, null, action, name ? { name } : {});
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError("This name is already in the list.");
    if (isForeignKeyViolation(e)) throw new UserError("Questions already use this, so it cannot be removed. You can rename it.");
    throw e;
  }
}

export const listExams = () => withPlatform((tx) => tx.select().from(exams));

export async function addChapter(actor: PlatformActor, subjectId: string, level: "I PU" | "II PU", raw: string) {
  const name = tidy(raw);
  await change(actor, "chapter.added", name, async (tx) => {
    const [last] = await tx.select({ n: max(chapters.position) }).from(chapters).where(and(eq(chapters.subjectId, subjectId), eq(chapters.level, level)));
    await tx.insert(chapters).values({ subjectId, level, name, position: (last?.n ?? 0) + 1 });
  });
}
export async function addTopic(actor: PlatformActor, chapterId: string, raw: string) {
  const name = tidy(raw);
  await change(actor, "topic.added", name, async (tx) => {
    const [last] = await tx.select({ n: max(topics.position) }).from(topics).where(eq(topics.chapterId, chapterId));
    await tx.insert(topics).values({ chapterId, name, position: (last?.n ?? 0) + 1 });
  });
}
export async function saveChapter(actor: PlatformActor, id: string, raw: string, examIds: string[]) {
  const name = tidy(raw);
  await change(actor, "chapter.changed", name, async (tx) => {
    await tx.update(chapters).set({ name }).where(eq(chapters.id, id));
    await tx.delete(examChapters).where(eq(examChapters.chapterId, id));
    if (examIds.length) await tx.insert(examChapters).values([...new Set(examIds)].map((examId) => ({ examId, chapterId: id })));
  });
}
export const removeChapter = (actor: PlatformActor, id: string) => change(actor, "chapter.removed", "", (tx) => tx.delete(chapters).where(eq(chapters.id, id)));
export const removeTopic = (actor: PlatformActor, id: string) => change(actor, "topic.removed", "", (tx) => tx.delete(topics).where(eq(topics.id, id)));
