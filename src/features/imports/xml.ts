import { XMLParser } from "fast-xml-parser";
import { UserError } from "@/lib/errors";

export type Node = { name: string; props: Record<string, string>; children: Node[]; text: string };
type Raw = Record<string, unknown>;

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "", trimValues: false, parseTagValue: false, parseAttributeValue: false, ignoreDeclaration: true, ignorePiTags: true });

const build = (raw: Raw[]): Node[] =>
  raw.flatMap((r) => {
    const name = Object.keys(r).find((k) => k !== ":@" && k !== "#text");
    if (!name) return [];
    const inner = r[name] as Raw[];
    return [{ name, props: (r[":@"] as Record<string, string>) ?? {}, children: build(inner), text: inner.map((i) => ("#text" in i ? String(i["#text"]) : "")).join("") }];
  });

export function readXml(source: string): Node {
  // Word never writes one. In a hostile file it can make a few bytes expand into gigabytes.
  if (/<!DOCTYPE/i.test(source)) throw new UserError("This Word file could not be read. Open it in Word, save a new copy and try again.");
  return { name: "", props: {}, children: build(parser.parse(source) as Raw[]), text: "" };
}

export const child = (node: Node, name: string) => node.children.find((c) => c.name === name);
export const children = (node: Node, name: string) => node.children.filter((c) => c.name === name);
export const prop = (node: Node, name: string): string | undefined => node.props[name];
export const all = (node: Node, name: string): Node[] => node.children.flatMap((c) => [...(c.name === name ? [c] : []), ...all(c, name)]);
