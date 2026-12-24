import ExcelJS from "exceljs";
import JSZip from "jszip";
import { UserError } from "./errors";

const MAX_BYTES = 2 * 1024 * 1024;
/** A small file can unpack to gigabytes, which would stop the server for everybody. */
const MAX_UNPACKED = 40 * 1024 * 1024;

async function unpacksSafely(bytes: ArrayBuffer): Promise<boolean> {
  const zip = await JSZip.loadAsync(bytes);
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    // Counted while unpacking, because the size written in the file can be false.
    const fits = await new Promise<boolean>((done, fail) => {
      const stream = entry.nodeStream();
      stream.on("data", (part: Buffer) => { total += part.length; if (total > MAX_UNPACKED) { stream.pause(); done(false); } });
      stream.on("end", () => done(true));
      stream.on("error", fail);
    });
    if (!fits) return false;
  }
  return true;
}

export type SheetColumn = { header: string; width: number };
export type SheetRow = { row: number; cells: string[]; dateIn?: string };

export async function makeTemplate(name: string, columns: SheetColumn[], reference?: { name: string; columns: SheetColumn[]; rows: string[][] }): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  for (const part of [{ name, columns, rows: [] as string[][] }, ...(reference ? [reference] : [])]) {
    const sheet = book.addWorksheet(part.name);
    // Text format stops Excel from turning 1/2 into a date or dropping leading zeros.
    sheet.columns = part.columns.map((c) => ({ ...c, style: { numFmt: "@" } }));
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    part.rows.forEach((r) => sheet.addRow(r));
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** Reads the first sheet. The header row must match the template exactly, apart from letter case. */
export async function readSheet(file: File, headers: string[], maxRows: number, thing: string): Promise<SheetRow[]> {
  if (!file.size) throw new UserError("Choose an Excel file first.");
  if (file.size > MAX_BYTES) throw new UserError("The file is larger than 2 MB. Split it into smaller files.");
  const book = new ExcelJS.Workbook();
  try {
    const bytes = await file.arrayBuffer();
    if (!(await unpacksSafely(bytes))) throw new UserError("This file is too large once opened. Copy only the rows you need into the template.");
    await book.xlsx.load(bytes);
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("This file could not be read. Save it as an Excel workbook (.xlsx) and try again.");
  }
  const sheet = book.worksheets[0];
  if (!sheet) throw new UserError("The workbook has no sheets.");
  const text = (row: ExcelJS.Row, i: number) => row.getCell(i + 1).text.trim();
  if (!headers.every((h, i) => text(sheet.getRow(1), i).toLowerCase() === h.toLowerCase())) {
    throw new UserError(`The first row must be: ${headers.join(", ")}. Download the template to get the right layout.`);
  }
  const rows: SheetRow[] = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const cells = headers.map((_, i) => text(row, i));
    if (cells.some(Boolean)) rows.push({ row: number, cells, dateIn: headers.find((_, i) => row.getCell(i + 1).value instanceof Date) });
  });
  if (!rows.length) throw new UserError(`The sheet has no ${thing} under the header row.`);
  if (rows.length > maxRows) throw new UserError(`One file can hold ${maxRows} ${thing}. This one has ${rows.length}. Split it into smaller files.`);
  return rows;
}
