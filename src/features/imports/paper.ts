// Finds questions, options, answers and explanations in the lines of a Word or PDF paper.
// It never guesses an answer: anything doubtful becomes a note that a person must clear.

export const LOST_EQUATION = "\uE000";
export const LOST_PICTURE = "\uE001";
export const UNSURE_EQUATION = "\uE002";

/** `wrapped` means that lines break where the page ends (PDF), not where a paragraph ends (Word). */
export type Paper = { lines: string[]; pictures: { id: string; bytes: Buffer }[]; wrapped: boolean };
export type Found = { number: number; stem: string; options: { id: string; text: string }[]; correct: string[]; numericAnswer: string; explanation: string; notes: string[] };

type Style = "(a)" | "(A)" | "(1)" | "a)" | "A)" | "1)" | "a." | "A.";
type Working = Found & { style?: Style; part: "stem" | "options" | "explanation"; inner: number; done: boolean };

const styles: Record<Style, { open: string; close: string; first: string }> = {
  "(a)": { open: "\\(\\s?", close: "\\s?\\)", first: "a" }, "(A)": { open: "\\(\\s?", close: "\\s?\\)", first: "A" }, "(1)": { open: "\\(\\s?", close: "\\s?\\)", first: "1" },
  "a)": { open: "", close: "\\s?\\)", first: "a" }, "A)": { open: "", close: "\\s?\\)", first: "A" }, "1)": { open: "", close: "\\s?\\)", first: "1" },
  "a.": { open: "", close: "\\.", first: "a" }, "A.": { open: "", close: "\\.", first: "A" },
};
const ids = "abcdef";
const labelAt = (style: Style, i: number) => String.fromCharCode(styles[style].first.charCodeAt(0) + i);
/** Hides equations, so that brackets inside them are never taken for option labels. */
const masked = (line: string) => line.replace(/\\\$/g, "\u0002\u0002").replace(/\$[^$]*\$/g, (m) => "\u0001".repeat(m.length));

function find(line: string, style: Style, i: number, from: number): { start: number; end: number } | undefined {
  if (i >= ids.length) return;
  const { open, close } = styles[style];
  // "A." also ends sentences, so in the middle of a line it needs a wide gap before it.
  const before = style.endsWith(".") ? "(?:^|\\t\\s*|\\s{2,})" : "(?:^|\\s)";
  const re = new RegExp(`(${before})${open}${labelAt(style, i)}${close}(?=\\s|\\S|$)`, "g");
  re.lastIndex = from;
  const m = re.exec(line);
  return m ? { start: m.index + m[1]!.length, end: m.index + m[0].length } : undefined;
}

/** Splits a line into the text before the first option and the options that follow. */
function optionsIn(line: string, q: Working): { before: string; texts: string[]; style: Style } | undefined {
  const text = masked(line);
  for (const style of q.style ? [q.style] : (Object.keys(styles) as Style[])) {
    const first = find(text, style, q.options.length, 0);
    if (!first) continue;
    const marks = [first];
    for (let next; (next = find(text, style, q.options.length + marks.length, marks.at(-1)!.end)); ) marks.push(next);
    // In the middle of a sentence, a lone "(a)" is not an option.
    if (first.start > 0 && text.slice(0, first.start).trim() && marks.length < 2) continue;
    return { style, before: line.slice(0, first.start).trim(), texts: marks.map((m, i) => line.slice(m.end, marks[i + 1]?.start).trim()) };
  }
}

const start = /^(?:(?:Q(?:uestion|ues)?\s*\.?\s*(?:No\.?)?\s*)(\d{1,3})\s*[.):\]-]?|(\d{1,3})\s*([.):\]](?!\d)|\t))\s*(.*)$/i;
const answerLine = /^(?:ans(?:wer)?|correct\s+(?:answer|option)|key)\b\.?\s*(?:is\b)?\s*[:=\-–]*\s*(.*)$/i;
const explanationLine = /^(?:explanation|solution|sol|exp|hint|reason(?:ing)?)\s*[.:\-–]+\s*(.*)$/i;
const keyHeading = /^\W*(?:answer\s*keys?|answers?|keys?|key\s+answers?|correct\s+answers?)\W*(?:(?:for|to|of|with)\b.{0,40})?$|^\W*(?:hints?\s*(?:and|&)\s*)?solutions\W*$/i;
const sectionHeading = /^(?:section|part|physics|chemistry|mathematics|maths|biology|botany|zoology|instructions?|time\s*:|max(?:imum)?\.?\s*marks)\b.{0,60}$/i;
const letters = "\\(?\\s?[A-Fa-f1-6]\\s?\\)?";
const letterList = new RegExp(`^(${letters}(?:\\s*(?:,|&|and)\\s*${letters})*)(?=[\\s.,;:]|$)(.*)$`);
const numberValue = /^([+-]?(?:\d+\.?\d*|\.\d+))(?![\d,/^]|\s*\$)(.*)$/;
const pair = /(?:^|[\s,;|(])(?:Q\.?\s*)?(\d{1,3})\s*[.):\-–=]?\s*(\(?[A-Fa-f]\)?(?:\s*[,&]\s*\(?[A-Fa-f]\)?(?!\w))*|\(?-?\d+(?:\.\d+)?\)?)(?=[\s,;|.]|$)/g;

/** Returns false when the text is not an answer this question could have. */
function setAnswer(q: Working, written: string): boolean {
  const text = written.replace(/−/g, "-").trim();
  if (q.options.length) {
    const list = text.match(letterList)?.[1]?.match(/[A-Fa-f1-6]/g);
    const numbered = q.style?.includes("1");
    // A 2 is option 2 only when the options themselves have numbers.
    if (!list || list.some((l) => /\d/.test(l) !== !!numbered)) return false;
    const at = list.map((l) => (numbered ? Number(l) - 1 : ids.indexOf(l.toLowerCase())));
    if (at.some((i) => !q.options[i])) return false;
    q.correct = [...new Set(at.map((i) => q.options[i]!.id))].sort();
    return true;
  }
  const value = text.replace(/^\((.*)\)$/, "$1").match(numberValue)?.[1];
  if (value === undefined) return false;
  q.numericAnswer = String(Number(value));
  return true;
}

export function readQuestions({ lines, wrapped }: Pick<Paper, "lines" | "wrapped">): Found[] {
  const found: Working[] = [];
  let q: Working | undefined;
  let separator: string | undefined;
  let key = false;
  let explaining: Working | undefined;
  const join = (a: string, b: string) => {
    if (!a || !b) return a || b;
    // A new statement or picture starts a new paragraph even when the page wraps its lines.
    const fresh = !wrapped || /^(?:statement|assertion|reason|list|column|!\[|\||\(?(?:i{1,3}|iv|v)[).])/i.test(b);
    return fresh ? `${a}\n\n${b}` : a.endsWith("-") && /^[a-z]/.test(b) && /[a-z]-$/.test(a) ? a.slice(0, -1) + b : `${a} ${b}`;
  };
  const note = (w: Working, text: string) => { if (!w.notes.includes(text)) w.notes.push(text); };
  const answer = (w: Working, text: string) => { if (!setAnswer(w, text)) note(w, `The answer "${text.slice(0, 40)}" could not be matched to this question.`); };

  function addText(line: string) {
    if (!q) return;
    if (q.part === "explanation") { q.explanation = join(q.explanation, line); return; }
    const options = optionsIn(line, q);
    if (options && (q.part === "stem" ? q.stem || options.before : !options.before || wrapped || options.texts.length)) {
      if (options.before) {
        if (q.part === "stem") q.stem = join(q.stem, options.before);
        else if (q.options.length) q.options.at(-1)!.text = join(q.options.at(-1)!.text, options.before);
      }
      q.style = options.style; q.part = "options";
      for (const text of options.texts) q.options.push({ id: ids[q.options.length]!, text });
      // "(d) 5 m   Ans: b" at the end of the last option.
      const last = q.options.at(-1)!;
      const tail = last.text.match(/^(.*?)\s+(?:ans(?:wer)?|key)\s*[:.\-–]\s*(\(?[A-Fa-f1-6]\)?)\s*$/i);
      if (tail) { last.text = tail[1]!; q.done = true; answer(q, tail[2]!); }
      return;
    }
    if (q.part === "stem") q.stem = join(q.stem, line);
    else if (/^!\[/.test(line) || line.includes(LOST_PICTURE)) q.options.at(-1)!.text = join(q.options.at(-1)!.text, line);
    else if (q.done || (!wrapped && q.options.length >= 4)) note(q, `This text came after the options and was left out: "${line.slice(0, 80)}"`);
    else q.options.at(-1)!.text = join(q.options.at(-1)!.text, line);
  }

  function readKey(line: string): boolean {
    const text = line.replace(/−/g, "-");
    const pairs = [...text.matchAll(pair)];
    const waiting = (n: number) => found.find((w) => w.number === n && !w.correct.length && !w.numericAnswer);
    if (!pairs.length) return false;
    // "3. (b) Because the charge..." is one answer with its explanation.
    const alone = text.match(new RegExp(`^(?:Q\\.?\\s*)?(\\d{1,3})\\s*[.):\\-–]?\\s*(${letters})(?=[\\s.:])\\s*[.:\\-–]?\\s*(\\D.*)$`));
    if (alone && alone[3]!.length > 12 && pairs.length < 3) {
      const w = waiting(Number(alone[1]));
      if (!w) return false;
      answer(w, alone[2]!);
      w.explanation = alone[3]!.replace(/^(?:explanation|solution|sol|exp)\s*[.:\-–]+\s*/i, "");
      explaining = w;
      return true;
    }
    explaining = undefined;
    for (const [, n, value] of pairs) { const w = waiting(Number(n)); if (w) answer(w, value!); }
    return true;
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line.replaceAll(UNSURE_EQUATION, "")) continue;
    if (found.length && keyHeading.test(line)) { key = true; q = undefined; continue; }
    const m = line.match(start);
    const n = m ? Number(m[1] ?? m[2]) : 0;
    if (key) {
      if (readKey(line)) continue;
      // Another set of questions can follow the key of the first.
      if (!(m && n === 1 && m[4]!.length > 12)) { if (explaining) explaining.explanation = join(explaining.explanation, line); continue; }
      key = false; explaining = undefined;
    }
    if (m) {
      const last = found.at(-1), mark = m[1] ? "Q" : m[3]!;
      const optionsBegun = !!q?.options.length;
      const isOption = q && !optionsBegun && q.stem && mark === ")" && separator !== ")" && n === 1;
      const inList = q && !optionsBegun && q.part === "stem" && (n === q.inner + 1) && (q.inner > 0 || (n === 1 && q.stem && last!.number !== 0));
      const next = !last || mark === "Q" || n === last.number + 1 || (optionsBegun && n > last.number && n < last.number + 20) || (n === 1 && (!q || optionsBegun || !!q.numericAnswer));
      const belongs = q?.style === "1)" && n === q.options.length + 1 && mark === ")";
      if (next && !isOption && !inList && !belongs) {
        separator ??= mark;
        q = { number: n, stem: "", options: [], correct: [], numericAnswer: "", explanation: "", notes: [], part: "stem", inner: 0, done: false };
        found.push(q);
        if (m[4]) addText(m[4]);
        continue;
      }
      if (inList && !isOption) { q!.inner = n; q!.stem = `${q!.stem}\n\n${n}. ${m[4]}`; continue; }
    }
    if (!q) continue;
    const written = line.match(answerLine);
    if (written && (q.options.length || q.stem) && (/^(?:ans(?:wer)?|key|correct\s+\w+)\b\.?\s*(?:is\b)?\s*[:=\-–]/i.test(line) || letterList.test(written[1]!) || numberValue.test(written[1]!))) {
      q.done = true;
      if (written[1]) answer(q, written[1]);
      continue;
    }
    const explained = line.match(explanationLine);
    // "Reason:" is part of an assertion question until the options have been listed.
    if (explained && (q.options.length || q.done) && (!/^reason/i.test(line) || q.done)) { q.part = "explanation"; q.explanation = join(q.explanation, explained[1]!); continue; }
    if (q.options.length >= 2 && sectionHeading.test(line)) { q.done = true; continue; }
    addText(line);
  }

  return found.filter((w) => w.stem || w.options.length).map((w) => {
    const everything = [w.stem, w.explanation, ...w.options.map((o) => o.text)].join("\n");
    if (everything.includes(LOST_EQUATION)) note(w, "An equation was made with an old equation editor and could not be read. Type it again where it says [equation].");
    if (everything.includes(LOST_PICTURE)) note(w, "A picture could not be read. Add it again as a PNG or JPEG where it says [picture].");
    if (everything.includes(UNSURE_EQUATION)) note(w, "This has an equation, and PDF files lose the layout of equations. Compare it with the paper.");
    if (!everything.includes("![Picture]") && !everything.includes(LOST_PICTURE) && /\b(?:figure|fig\.|diagram|graph shown|circuit shown|shown below|given below in the|as shown)\b/i.test(w.stem)) note(w, "This mentions a figure, but no picture came with it.");
    if (w.options.length === 1) note(w, "Only one option was found.");
    if (w.options.length > 1 && w.options.length < 4) note(w, `Only ${w.options.length} options were found.`);
    const fix = (t: string) => t.replaceAll(LOST_EQUATION, " [equation] ").replaceAll(LOST_PICTURE, " [picture] ").replaceAll(UNSURE_EQUATION, "").replace(/[ \t]+/g, " ").trim();
    return { number: w.number, stem: fix(w.stem), options: w.options.map((o) => ({ id: o.id, text: fix(o.text) })), correct: w.correct, numericAnswer: w.numericAnswer, explanation: fix(w.explanation), notes: w.notes };
  });
}
