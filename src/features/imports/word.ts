import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { UserError } from "@/lib/errors";
import { append, plainText, raised, toLatex } from "./equation";
import { LOST_EQUATION, LOST_PICTURE, type Paper } from "./paper";
import { all, child, children, prop, readXml, type Node } from "./xml";

const UNREADABLE = "This file could not be read. Open it in Word, save it as a Word document (.docx) and try again.";
const MAX_XML = 40 * 1024 * 1024;
const MAX_PICTURE = 1024 * 1024;

/** Stops as soon as a part grows past its limit, whatever size the file claims. */
function unpack(entry: JSZip.JSZipObject, limit: number): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream() as NodeJS.ReadableStream & { destroy?: () => void };
    stream.on("data", (part: Buffer) => {
      size += part.length;
      if (size > limit) { stream.pause(); stream.destroy?.(); resolve(undefined); }
      else parts.push(part);
    });
    stream.on("end", () => resolve(Buffer.concat(parts)));
    stream.on("error", reject);
  });
}

const romans: [number, string][] = [[100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
function label(n: number, format: string): string {
  const letter = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
  let roman = "", left = n;
  for (const [value, text] of romans) while (left >= value) { roman += text; left -= value; }
  return { lowerLetter: letter, upperLetter: letter.toUpperCase(), lowerRoman: roman, upperRoman: roman.toUpperCase() }[format] ?? String(n);
}

type Place = { list: string; level: number };
/** Word does not store automatic numbers such as "1." or "(a)" in the text, so they are counted here. */
function numbering(definitions?: Node, styles?: Node) {
  const root = definitions && child(definitions, "w:numbering");
  const lists = new Map((root ? children(root, "w:abstractNum") : []).map((a) => [prop(a, "w:abstractNumId"), children(a, "w:lvl")]));
  const uses = new Map((root ? children(root, "w:num") : []).map((n) => {
    const starts = new Map(children(n, "w:lvlOverride").flatMap((o) => { const s = child(o, "w:startOverride"); return s ? [[Number(prop(o, "w:ilvl")), Number(prop(s, "w:val"))] as const] : []; }));
    const kind = child(n, "w:abstractNumId");
    return [prop(n, "w:numId"), { kind: kind && prop(kind, "w:val"), starts, begun: false }];
  }));
  const read = (properties: Node | undefined): Partial<Place> => {
    const n = properties && child(properties, "w:numPr");
    const id = n && child(n, "w:numId"), level = n && child(n, "w:ilvl");
    return { list: id && prop(id, "w:val"), level: level && Number(prop(level, "w:val")) };
  };
  const byStyle = new Map((styles ? all(styles, "w:style") : []).map((s) => { const parent = child(s, "w:basedOn"); return [prop(s, "w:styleId"), { ...read(child(s, "w:pPr")), parent: parent && prop(parent, "w:val") }]; }));
  const counts = new Map<string, number[]>();
  return (properties: Node | undefined): string => {
    let place = read(properties);
    const named = properties && child(properties, "w:pStyle");
    let style = named && byStyle.get(prop(named, "w:val"));
    for (let depth = 0; !place.list && style && depth < 10; depth++) { place = { list: style.list, level: place.level ?? style.level }; style = byStyle.get(style.parent); }
    const use = uses.get(place.list), levels = use && lists.get(use.kind);
    if (!use?.kind || !levels) return "";
    const depth = place.level ?? 0;
    const settings = (l: number) => { const d = levels.find((x) => Number(prop(x, "w:ilvl")) === l); const get = (n: string) => { const c = d && child(d, n); return c && prop(c, "w:val"); }; return { start: Number(get("w:start") ?? 1), format: get("w:numFmt") ?? "decimal", text: get("w:lvlText") ?? "" }; };
    const count = counts.get(use.kind) ?? [];
    counts.set(use.kind, count);
    if (!use.begun) { use.begun = true; for (const [l, start] of use.starts) { count[l] = start - 1; count.length = Math.max(l + 1, 0); } }
    count[depth] = (count[depth] ?? settings(depth).start - 1) + 1;
    count.length = depth + 1;
    const { format, text } = settings(depth);
    if (format === "bullet" || format === "none") return "";
    return `${text.replace(/%(\d)/g, (_, l: string) => label(count[Number(l) - 1] ?? 1, settings(Number(l) - 1).format))} `;
  };
}

// The old Symbol font keeps Greek letters and signs under ordinary letters.
const symbolFont: Record<number, string> = Object.fromEntries([
  ...[..."αβχδεφγηιϕκλμνοπθρστυϖωξψζ"].map((c, i) => [0x61 + i, c]), ...[..."ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ"].map((c, i) => [0x41 + i, c]),
  [0xa3, "≤"], [0xb3, "≥"], [0xb4, "×"], [0xb1, "±"], [0xb0, "°"], [0xa5, "∞"], [0xb9, "≠"], [0xbb, "≈"], [0xae, "→"], [0xd6, "√"], [0xf2, "∫"], [0xb5, "∝"], [0xd7, "⋅"], [0x2d, "−"], [0xb6, "∂"], [0xd1, "∇"], [0xce, "∈"], [0xde, "⇒"], [0x5c, "∴"],
]);
const fromSymbol = (code: number) => symbolFont[code & 0xff] ?? (code & 0xff ? String.fromCharCode(code & 0xff) : "");

export async function readWord(bytes: Buffer): Promise<Paper> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new UserError(UNREADABLE); }
  const xml = async (path: string) => {
    const entry = zip.file(path);
    if (!entry) return;
    const data = await unpack(entry, MAX_XML);
    if (!data) throw new UserError("This Word file is too large to read. Split it into smaller files.");
    return readXml(data.toString("utf8"));
  };
  const [document, definitions, styles, relations] = await Promise.all(["word/document.xml", "word/numbering.xml", "word/styles.xml", "word/_rels/document.xml.rels"].map(xml));
  const root = document && child(document, "w:document"), body = root && child(root, "w:body");
  if (!body) throw new UserError(UNREADABLE);
  const number = numbering(definitions, styles);
  const targets = new Map((relations ? all(relations, "Relationship") : []).map((r) => [prop(r, "Id"), prop(r, "Target") ?? ""]));
  const pictures = new Map<string, { id: string; bytes: Buffer }>();

  async function picture(node: Node): Promise<string> {
    let out = "";
    for (const ref of [...all(node, "a:blip").map((b) => prop(b, "r:embed")), ...all(node, "v:imagedata").map((b) => prop(b, "r:id"))]) {
      const target = (targets.get(ref) ?? "").replace(/^\/?(word\/)?/, "word/");
      let found = pictures.get(target);
      if (!found && /\.(png|jpe?g|webp)$/i.test(target) && zip.file(target)) {
        const data = await unpack(zip.file(target)!, MAX_PICTURE);
        if (data) pictures.set(target, (found = { id: randomUUID(), bytes: data }));
      }
      out += found ? `\n![Picture](media:${found.id})\n` : LOST_PICTURE;
    }
    return out;
  }

  async function inline(nodes: Node[]): Promise<string> {
    let out = "";
    // Word often splits one power into several runs. They are joined before being raised.
    let small = "", up = false;
    const flush = () => { out = append(out, small && raised(small, up)); small = ""; };
    for (const node of nodes) {
      if (node.name === "w:r") {
        const pr = child(node, "w:rPr");
        const place = pr && child(pr, "w:vertAlign"), kind = place && prop(place, "w:val");
        const fonts = pr && child(pr, "w:rFonts"), symbol = fonts && prop(fonts, "w:ascii") === "Symbol";
        for (const part of node.children) {
          let text = "";
          if (part.name === "w:t") text = [...part.text].map((c) => { const code = c.codePointAt(0)!; return symbol || (code >= 0xf020 && code <= 0xf0ff) ? fromSymbol(code) : c; }).join("");
          else if (part.name === "w:sym") text = prop(part, "w:font") === "Symbol" ? fromSymbol(parseInt(prop(part, "w:char") ?? "0", 16)) : "";
          else if (part.name === "w:noBreakHyphen") text = "-";
          if (text && (kind === "superscript" || kind === "subscript") && text.trim()) {
            if (small && up !== (kind === "superscript")) flush();
            up = kind === "superscript"; small += text;
            continue;
          }
          if (!text && !["w:tab", "w:br", "w:cr", "w:drawing", "w:pict", "w:object", "mc:AlternateContent"].includes(part.name)) continue;
          flush();
          if (text) out += plainText(text);
          else if (part.name === "w:tab") out += "\t";
          else if (part.name === "w:br" || part.name === "w:cr") out += "\n";
          else if (part.name === "w:object") out += LOST_EQUATION; // MathType and other old equation editors
          else out += await picture(part.name === "mc:AlternateContent" ? child(part, "mc:Choice") ?? part : part);
        }
      } else if (node.name === "m:oMath" || node.name === "m:oMathPara") {
        flush();
        for (const equation of node.name === "m:oMath" ? [node] : children(node, "m:oMath")) { const tex = toLatex(equation); if (tex) out = append(out, `$${tex}$`); }
      } else if (["w:ins", "w:hyperlink", "w:smartTag", "w:sdt", "w:sdtContent", "w:fldSimple", "w:customXml", "w:moveTo"].includes(node.name)) {
        flush();
        out += await inline(node.children);
      }
    }
    flush();
    return out;
  }

  const lines: string[] = [];
  const paragraph = async (p: Node) => {
    const text = await inline(p.children);
    // Numbers are counted only for paragraphs that show something, as Word does with hidden ones.
    return text.trim() ? number(child(p, "w:pPr")) + text : "";
  };
  const blocks = async (nodes: Node[], add: (text: string) => void): Promise<void> => {
    for (const node of nodes) {
      if (node.name === "w:p") add(await paragraph(node));
      else if (node.name === "w:sdt" || node.name === "w:sdtContent" || node.name === "w:ins" || node.name === "w:customXml") await blocks(node.children, add);
      else if (node.name === "w:tbl") {
        const rows: string[][] = [];
        for (const row of children(node, "w:tr")) {
          const cells: string[] = [];
          for (const cell of children(row, "w:tc")) { const inner: string[] = []; await blocks(cell.children, (t) => inner.push(t)); cells.push(inner.filter((t) => t.trim()).join("\n")); }
          rows.push(cells);
        }
        table(rows).forEach(add);
      }
    }
  };
  await blocks(body.children, (text) => lines.push(text));
  // A picture keeps its own line, so that it is never mistaken for part of a sentence.
  return { lines: lines.flatMap((l) => (l.startsWith("|") ? [l] : l.split("\n"))), pictures: [...pictures.values()], wrapped: false };
}

const option = /^\(?([A-Fa-f1-4])[).]\s*\S/;
/** Tables are used for options and answer keys, and also for real data such as "match the columns". */
export function table(rows: string[][]): string[] {
  const cells = rows.flat().filter((c) => c.trim());
  const short = (c: string) => /^\W*(\d{1,3}|[A-Fa-f]|\d{1,3}\W+[A-Fa-f]|q\.?\s*(no|number)?\.?|question( no\.?)?|ans(wer)?s?|key)\W*$/i.test(c.trim());
  if (cells.length && cells.every((c) => short(c) || /^-?\d+(\.\d+)?$/.test(c.trim()))) {
    const out: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      const [top, below] = [rows[i]!, rows[i + 1]];
      const numbers = top.filter((c) => /^\W*\d{1,3}\W*$/.test(c)).length;
      // A row of question numbers above a row of answers.
      if (below && top.length > 2 && numbers >= top.length - 1) { out.push(top.flatMap((c, j) => (/\d/.test(c) && below[j]?.trim() ? [`${c.replace(/\D/g, "")}. ${below[j]!.trim()}`] : [])).join("  ")); i++; }
      else out.push(top.join("  "));
    }
    return out;
  }
  const labels = cells.map((c) => c.match(option)?.[1]?.toLowerCase());
  const inOrder = labels.every((l, i) => l === "abcdef"[i]) || labels.every((l, i) => l === String(i + 1));
  const numbered = rows.some((r) => /^\s*(Q\.?\s*)?\d{1,3}\s*[.)]?\s*$/i.test(r[0] ?? "") || /^\s*(Q\.?\s*)?\d{1,3}\s*[.)]\s*\S/.test(r[0] ?? ""));
  if (cells.length === 1 || inOrder || numbered) return rows.flatMap((r) => r.filter((c) => c.trim()).join("\t").split("\n"));
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => (r[i] ?? "").replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|")).join(" | ")} |`;
  return rows.length ? [[line(rows[0]!), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n")] : [];
}
