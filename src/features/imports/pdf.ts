import { UserError } from "@/lib/errors";
import { append, plainText, raised } from "./equation";
import { UNSURE_EQUATION, type Paper } from "./paper";

const MAX_PAGES = 60;
type Piece = { text: string; x: number; y: number; size: number; end: number };

/** Puts the pieces of one column back into lines, top to bottom. */
function toLines(pieces: Piece[]): string[] {
  const rows: { y: number; size: number; pieces: Piece[] }[] = [];
  for (const p of [...pieces].sort((a, b) => b.size - a.size || b.y - a.y)) {
    // Small raised or lowered text belongs to the larger line beside it.
    const row = rows.find((r) => Math.abs(r.y - p.y) < (p.size < r.size * 0.85 ? r.size * 0.62 : r.size * 0.3));
    if (row) row.pieces.push(p);
    else rows.push({ y: p.y, size: p.size, pieces: [p] });
  }
  return rows.sort((a, b) => b.y - a.y).map((row) => {
    let out = "", small = "", up = false, end: number | undefined;
    const flush = () => { out = append(out, small && raised(small, up)); small = ""; };
    for (const p of row.pieces.sort((a, b) => a.x - b.x)) {
      const gap = end === undefined ? 0 : p.x - end;
      const shift = p.y - row.y;
      const isSmall = p.size < row.size * 0.85 && Math.abs(shift) > row.size * 0.05 && p.text.trim() !== "";
      if (isSmall) {
        if (small && up !== shift > 0) flush();
        up = shift > 0; small += p.text;
      } else {
        flush();
        if (gap > row.size * 1.2) out += "\t";
        else if (gap > row.size * 0.18 && !/\s$/.test(out) && !/^\s/.test(p.text)) out += " ";
        out += plainText(p.text);
      }
      end = p.x + (p.end - p.x);
    }
    flush();
    // Equation letters and signs, or several raised pieces together, mean that a layout was lost.
    const equation = row.pieces.some((p) => /[\u{1D400}-\u{1D7FF}\u222b\u2211\u220f\u221a\u2202]|[\uE000-\uF8FF]|\uFFFD/u.test(p.text)) || /\}\s*[_^]\{/.test(out);
    return out.trim().replace(/[\uE000-\uF8FF]/g, "\uFFFD") + (equation ? UNSURE_EQUATION : "");
  }).filter(Boolean);
}

/** Printed papers often have two columns. The space between them is a strip that almost nothing crosses. */
function columns(pieces: Piece[], width: number): Piece[][] {
  const real = pieces.filter((p) => p.text.trim());
  let best: { x: number; crossing: Piece[] } | undefined;
  for (let x = width * 0.4; x <= width * 0.6; x += 4) {
    const crossing = real.filter((p) => p.x < x - 2 && p.end > x + 2);
    if (!best || crossing.length < best.crossing.length) best = { x, crossing };
  }
  const left = real.filter((p) => p.end <= best!.x + 2), right = real.filter((p) => p.x >= best!.x - 2);
  const rowsOf = (list: Piece[]) => new Set(list.map((p) => Math.round(p.y / 4)));
  const [l, r] = [rowsOf(left), rowsOf(right)];
  const startsTogether = (() => { const xs = right.map((p) => Math.round(p.x / 3)); const most = Math.max(0, ...[...new Set(xs)].map((v) => xs.filter((x) => Math.abs(x - v) <= 1).length)); return most >= r.size * 0.35; })();
  if (best!.crossing.length > real.length * 0.04 || l.size < 6 || r.size < 6 || !startsTogether) return [pieces];
  // Titles across the page are read first, and anything else that crosses stays with the left column.
  const top = Math.max(...left.map((p) => p.y), ...right.map((p) => p.y));
  const title = best!.crossing.filter((p) => p.y > top);
  return [title, [...left, ...best!.crossing.filter((p) => p.y <= top)], right];
}

export async function readPdf(bytes: Buffer): Promise<Paper> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  try {
    let doc;
    try { doc = await task.promise; } catch (e) {
      throw new UserError(e instanceof Error && e.name === "PasswordException" ? "This PDF has a password. Save a copy without one and try again." : "This PDF could not be read. Open it, save a new copy and try again.");
    }
    if (doc.numPages > MAX_PAGES) throw new UserError(`This PDF has ${doc.numPages} pages. One file can have ${MAX_PAGES}. Split it into smaller files.`);
    const pages: string[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { width } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const pieces = items.flatMap((i) => {
        if (!("str" in i) || !i.str) return [];
        const [a, b, , , x, y] = i.transform as number[];
        return Math.abs(b!) > Math.abs(a!) ? [] : [{ text: i.str, x: x!, y: y!, size: Math.hypot(a!, b!) || i.height, end: x! + i.width }]; // sideways text is a watermark or a margin note
      });
      pages.push(columns(pieces, width).flatMap(toLines));
      page.cleanup();
    }
    if (pages.flat().join("").length < 40) throw new UserError("This PDF has no text in it. It is probably a scan or a photo, which cannot be read yet. Type the questions, or use the Word file it was made from.");
    // Headers and footers repeat on most pages. Only the edges are checked, so repeated options stay.
    const seen = new Map<string, number>();
    const edge = (lines: string[]) => new Set([...lines.slice(0, 2), ...lines.slice(-2)]);
    for (const lines of pages) for (const l of edge(lines)) seen.set(l, (seen.get(l) ?? 0) + 1);
    const clean = pages.flatMap((lines) => lines.filter((l, i) => {
      const atEdge = i < 2 || i >= lines.length - 2;
      return !(atEdge && ((pages.length > 2 && seen.get(l)! > pages.length * 0.6) || /^(page\s*)?[-–]?\s*\d{1,3}\s*[-–]?(\s*(of|\/)\s*\d{1,3})?$/i.test(l)));
    }));
    return { lines: clean, pictures: [], wrapped: true };
  } finally {
    await task.destroy();
  }
}
