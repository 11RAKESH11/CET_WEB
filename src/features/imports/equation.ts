import type { Node } from "./xml";
import { child, children, prop } from "./xml";

// Turns Word's equation format (OMML) into LaTeX.

const greek: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "varepsilon", ϵ: "epsilon", ζ: "zeta", η: "eta", θ: "theta", ϑ: "vartheta", ι: "iota", κ: "kappa", λ: "lambda", μ: "mu", µ: "mu", ν: "nu", ξ: "xi",
  π: "pi", ρ: "rho", σ: "sigma", ς: "varsigma", τ: "tau", υ: "upsilon", φ: "varphi", ϕ: "phi", χ: "chi", ψ: "psi", ω: "omega", Γ: "Gamma", Δ: "Delta", "∆": "Delta", Θ: "Theta", Λ: "Lambda", Ξ: "Xi", Π: "Pi",
  Σ: "Sigma", Φ: "Phi", Ψ: "Psi", Ω: "Omega",
};
const symbols: Record<string, string> = {
  "×": "times", "÷": "div", "±": "pm", "∓": "mp", "⋅": "cdot", "·": "cdot", "∙": "cdot", "≤": "le", "≥": "ge", "≠": "ne", "≈": "approx", "≡": "equiv", "∝": "propto", "∞": "infty", "→": "to", "←": "leftarrow", "↔": "leftrightarrow",
  "⇒": "Rightarrow", "⇌": "rightleftharpoons", "⇔": "Leftrightarrow", "∫": "int", "∬": "iint", "∮": "oint", "∑": "sum", "∏": "prod", "∂": "partial", "∇": "nabla", "∈": "in", "∉": "notin", "⊂": "subset", "⊆": "subseteq", "∪": "cup", "∩": "cap",
  "∅": "emptyset", "∀": "forall", "∃": "exists", "°": "degree", "∠": "angle", "⊥": "perp", "∥": "parallel", "∴": "therefore", "∵": "because", "…": "ldots", "⋯": "cdots", "′": "prime", "ℏ": "hbar", "ℓ": "ell", "√": "surd",
};
const functions = ["arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "lim", "max", "min", "exp", "det", "gcd", "deg"];
const accents: Record<string, string> = { "̂": "hat", "^": "hat", "⃗": "vec", "→": "vec", "̅": "overline", "̄": "bar", "¯": "bar", "‾": "overline", "̇": "dot", "̈": "ddot", "̃": "tilde", "~": "tilde" };

/** Word and PDF write 𝑥 with special letters. Ordinary ones are easier to edit. */
export const plainLetters = (text: string) => text.replace(/[\u{1D400}-\u{1D7FF}\u210e\u2126]/gu, (c) => c.normalize("NFKC"));

export function mathText(text: string): string {
  let out = "";
  for (const c of plainLetters(text)) {
    const name = greek[c] ?? symbols[c];
    if (name) out += `\\${name} `;
    else if (c === "−" || c === "–") out += "-";
    else if ("%#&_$".includes(c)) out += `\\${c}`;
    else if (c === "{" || c === "}") out += `\\${c}`;
    else if (c === "\\") out += "\\backslash ";
    else if (c === "^") out += "\\wedge ";
    else if (/[\u200b\u2061-\u2064]/.test(c)) continue;
    else out += /\s/.test(c) ? " " : c;
  }
  return out;
}

const textOf = (node: Node) => children(node, "m:t").map((t) => t.text).join("");
const inside = (node: Node, name: string) => { const c = child(node, name); return c ? convert(c.children) : ""; };
/** Attributes may be missing, or present but empty, and the two mean different things. */
const setting = (node: Node, group: string, name: string) => { const p = child(node, group); const s = p && child(p, name); return s ? prop(s, "m:val") ?? "" : undefined; };
const on = (value: string | undefined) => value !== undefined && !["0", "off", "false"].includes(value);

function run(node: Node): string {
  const text = textOf(node);
  const pr = child(node, "m:rPr");
  if (pr && child(pr, "m:nor")) return `\\text{${plainLetters(text).replace(/[\\{}$%#&_^~]/g, "")}}`;
  if (functions.includes(text.trim())) return `\\${text.trim()} `;
  const upright = pr && child(pr, "m:sty") && prop(child(pr, "m:sty")!, "m:val") === "p";
  return upright && /^[A-Za-z]{2,}$/.test(text) ? `\\mathrm{${text}}` : mathText(text);
}

const fence = (c: string, side: "left" | "right") => `\\${side}${c === "" ? "." : ({ "{": "\\{", "}": "\\}", "〈": "\\langle ", "⟨": "\\langle ", "〉": "\\rangle ", "⟩": "\\rangle ", "‖": "\\|", "⌊": "\\lfloor ", "⌋": "\\rfloor ", "⌈": "\\lceil ", "⌉": "\\rceil " }[c] ?? c)}`;
/** Braces around anything longer than one character, so that powers attach to all of it. */
const base = (tex: string) => (tex.trim().length === 1 ? tex.trim() : `{${tex}}`);

function one(node: Node): string {
  switch (node.name) {
    case "m:r": return run(node);
    case "m:f": {
      const kind = setting(node, "m:fPr", "m:type");
      const [top, bottom] = [inside(node, "m:num"), inside(node, "m:den")];
      return kind === "lin" || kind === "skw" ? `${base(top)}/${base(bottom)}` : kind === "noBar" ? `{${top} \\atop ${bottom}}` : `\\frac{${top}}{${bottom}}`;
    }
    case "m:sSup": return `${base(inside(node, "m:e"))}^{${inside(node, "m:sup")}}`;
    case "m:sSub": return `${base(inside(node, "m:e"))}_{${inside(node, "m:sub")}}`;
    case "m:sSubSup": return `${base(inside(node, "m:e"))}_{${inside(node, "m:sub")}}^{${inside(node, "m:sup")}}`;
    case "m:sPre": return `{}_{${inside(node, "m:sub")}}^{${inside(node, "m:sup")}}${inside(node, "m:e")}`;
    case "m:rad": {
      const degree = on(setting(node, "m:radPr", "m:degHide")) ? "" : inside(node, "m:deg");
      return `\\sqrt${degree ? `[${degree}]` : ""}{${inside(node, "m:e")}}`;
    }
    case "m:nary": {
      const sign = mathText(setting(node, "m:naryPr", "m:chr") || "∫");
      const [low, high] = [inside(node, "m:sub"), inside(node, "m:sup")];
      return `${sign.trim()}${low && `_{${low}}`}${high && `^{${high}}`} ${inside(node, "m:e")}`;
    }
    case "m:d": {
      const open = setting(node, "m:dPr", "m:begChr") ?? "(", close = setting(node, "m:dPr", "m:endChr") ?? ")", between = setting(node, "m:dPr", "m:sepChr") ?? "|";
      return `${fence(open, "left")}${children(node, "m:e").map((e) => convert(e.children)).join(mathText(between))}${fence(close, "right")}`;
    }
    case "m:func": return `${inside(node, "m:fName")}${base(inside(node, "m:e"))}`;
    case "m:limLow": { const e = inside(node, "m:e").trim(); return /^\\(lim|max|min)$/.test(e) ? `${e}_{${inside(node, "m:lim")}} ` : `\\underset{${inside(node, "m:lim")}}{${e}}`; }
    case "m:limUpp": return `\\overset{${inside(node, "m:lim")}}{${inside(node, "m:e")}}`;
    case "m:acc": return `\\${accents[setting(node, "m:accPr", "m:chr") ?? "̂"] ?? "hat"}{${inside(node, "m:e")}}`;
    case "m:bar": return `\\${setting(node, "m:barPr", "m:pos") === "top" ? "overline" : "underline"}{${inside(node, "m:e")}}`;
    case "m:groupChr": { const c = setting(node, "m:groupChrPr", "m:chr"); return c === "→" ? `\\xrightarrow{${inside(node, "m:e")}}` : `\\underbrace{${inside(node, "m:e")}}`; }
    case "m:m": return `\\begin{matrix}${children(node, "m:mr").map((r) => children(r, "m:e").map((e) => convert(e.children)).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    case "m:eqArr": return `\\begin{aligned}${children(node, "m:e").map((e) => convert(e.children)).join(" \\\\ ")}\\end{aligned}`;
    case "m:borderBox": return `\\boxed{${inside(node, "m:e")}}`;
    default: return node.name.endsWith("Pr") ? "" : convert(node.children);
  }
}
const convert = (nodes: Node[]): string => nodes.map(one).join("");

export const toLatex = (equation: Node) => convert(equation.children).replace(/ {2,}/g, " ").trim();

/** A raised or lowered piece of ordinary text, such as the 2 in H₂O. */
export function raised(text: string, up: boolean) {
  const inner = mathText(text).trim();
  return inner && `$${up ? "^" : "_"}{${/^[A-Za-z]{2,}$/.test(inner) ? `\\mathrm{${inner}}` : inner}}$`;
}

/** Two equations side by side become one, because "$$" would start a different kind of equation. */
export const append = (out: string, math: string) => (math && /(^|[^\\])\$$/.test(out) ? out.slice(0, -1) + (/[A-Za-z]\$$/.test(out) ? " " : "") + math.slice(1) : out + math);

/** Keeps signs in ordinary text from being read as formatting. */
export const plainText = (text: string) => plainLetters(text).replace(/\\/g, "\\\\").replace(/[$`]/g, "\\$&").replace(/\*(?=\S)/g, "\\*").replace(/<(?=[A-Za-z/!])/g, "\\<").replace(/~~/g, "\\~\\~").replace(/\u00a0/g, " ").replace(/\u00ad/g, "");
