import ExcelJS from "exceljs";
import type { MarksData } from "./results";

export async function marksWorkbook({ test, rows, parts }: MarksData): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Marks");
  const several = parts.length > 1;
  sheet.columns = [["Rank", 8], ["Roll number", 16], ["Name", 28], ["Section", 20], ...(several ? parts.map((p) => [p, 14] as const) : []), ["Marks", 10], ["Out of", 10], ["Percentage", 12], ["Status", 16]].map(([header, width]) => ({ header: header as string, width: width as number }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const ordered = [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.loginId.localeCompare(b.loginId));
  for (const r of ordered) {
    const { best } = r;
    const percent = best?.maxScore ? Math.round(((best.score ?? 0) / best.maxScore) * 10000) / 100 : null;
    sheet.addRow([r.rank ?? null, r.loginId, r.name, r.section, ...(several ? (r.parts ?? parts.map(() => null)) : []), best?.score ?? null, best?.maxScore ?? null, percent, best ? (best.endedBy === "time" ? "Time ran out" : "Submitted") : r.open ? "Taking it now" : "Absent"]);
  }
  sheet.getColumn(2).numFmt = "@";
  book.title = test.title;
  return Buffer.from(await book.xlsx.writeBuffer());
}
