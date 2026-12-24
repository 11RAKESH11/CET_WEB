import type { Sql } from "postgres";
import { examsBySubject, syllabus } from "./syllabus-data";

/** Only fills an empty list, so later edits on the Syllabus page are never undone. */
export async function loadSyllabus(sql: Sql) {
  const [existing] = await sql`select 1 from chapters limit 1`;
  if (existing) return;
  await sql.begin(async (tx) => {
    for (const block of syllabus) {
      const lines = block.chapters.trim().split("\n");
      for (const [i, line] of lines.entries()) {
        // Some chapter names contain a colon, so split at the last one.
        const at = line.lastIndexOf(": ");
        const [chapter] = await tx`insert into chapters ${tx({ subject_id: block.subjectId, level: block.level, name: line.slice(0, at), position: i + 1 })} returning id`;
        const topics = line.slice(at + 2).split("; ").map((name, n) => ({ chapter_id: chapter!.id as string, name, position: n + 1 }));
        await tx`insert into topics ${tx(topics)}`;
        await tx`insert into exam_chapters ${tx((examsBySubject[block.subjectId] ?? []).map((exam_id) => ({ exam_id, chapter_id: chapter!.id as string })))}`;
      }
    }
  });
}
