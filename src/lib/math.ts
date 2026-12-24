import katex from "katex";
import "katex/contrib/mhchem";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

const parser = unified().use(remarkParse).use(remarkMath);

/** Returns a message for the first broken equation, so it is caught before a student sees it. */
export function equationProblem(text: string): string | undefined {
  const dollars = text.replace(/\\\$/g, "").match(/\$/g)?.length ?? 0;
  if (dollars % 2) return "An equation is missing its closing $ sign. For a money amount, type \\$.";
  let problem: string | undefined;
  visit(parser.parse(text), (node) => {
    if (!problem && node.type === "text" && node.position) {
      // A $ left in ordinary text means its equation was split, for example by an empty line.
      const written = text.slice(node.position.start.offset, node.position.end.offset);
      if (written.replace(/\\\$/g, "").includes("$")) problem = "An equation is broken up by an empty line or a picture. Keep each equation together between two $ signs.";
    }
    if (problem || (node.type !== "math" && node.type !== "inlineMath")) return;
    const source = (node as unknown as { value: string }).value;
    try {
      katex.renderToString(source, { throwOnError: true, strict: "ignore" });
    } catch {
      problem = `This equation cannot be read: ${source.slice(0, 80)}`;
    }
  });
  return problem;
}
