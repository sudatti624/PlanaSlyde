/** Just enough XML for Office files. Document types are refused, so entities cannot expand. */

export interface XmlNode {
  /** Without its prefix. */
  name: string;
  /** With their prefixes, because r:id and id mean different things. */
  attrs: Readonly<Record<string, string>>;
  children: XmlNode[];
  text: string;
}

export class XmlError extends Error {
  override name = "XmlError";
}

const MAX_DEPTH = 256;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (text: string) =>
  text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-z]{2,4});/g, (all, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name] ?? all;
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

/** A name is only tried from its beginning. Otherwise a long one without a value would take quadratic time. */
const ATTRIBUTE = /(?<![^\s="'])([^\s="']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "", attrs: {}, children: [], text: "" };
  const stack = [root];
  let at = 0;
  const until = (end: string) => {
    const found = source.indexOf(end, at);
    if (found < 0) throw new XmlError("Unexpected end");
    const part = source.slice(at, found);
    at = found + end.length;
    return part;
  };
  for (;;) {
    const open = source.indexOf("<", at);
    const parent = stack.at(-1) as XmlNode;
    if (open < 0) break;
    if (open > at) parent.text += decode(source.slice(at, open));
    at = open + 1;
    if (source.startsWith("!--", at)) until("-->");
    else if (source.startsWith("![CDATA[", at)) {
      at += 8;
      parent.text += until("]]>");
    } else if (source[at] === "?") until("?>");
    else if (source[at] === "!") throw new XmlError("Document types are not supported");
    else if (source[at] === "/") {
      at++;
      const name = until(">").trim();
      if (stack.length < 2 || local(name) !== parent.name) throw new XmlError(`Unexpected end of ${name}`);
      stack.pop();
    } else {
      // Attribute values may contain ">".
      let end = at;
      for (let quote = ""; end < source.length && (quote || source[end] !== ">"); end++) {
        const c = source[end] as string;
        if (quote ? c === quote : c === '"' || c === "'") quote = quote ? "" : c;
      }
      if (end >= source.length) throw new XmlError("Unexpected end");
      const closed = source[end - 1] === "/";
      const tag = source.slice(at, closed ? end - 1 : end);
      at = end + 1;
      const space = tag.search(/\s/);
      const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
      if (space > 0) for (const [, name = "", a, b] of tag.slice(space).matchAll(ATTRIBUTE)) attrs[name] = decode(a ?? b ?? "");
      const node: XmlNode = { name: local(space < 0 ? tag : tag.slice(0, space)), attrs, children: [], text: "" };
      parent.children.push(node);
      if (!closed) stack.push(node);
      if (stack.length > MAX_DEPTH) throw new XmlError("Nested too deeply");
    }
  }
  const [first] = root.children;
  if (stack.length !== 1 || !first) throw new XmlError("Unexpected end");
  return first;
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Follows a path of names, always taking the first match. */
export const find = (node: XmlNode | null | undefined, ...path: string[]): XmlNode | null =>
  path.reduce<XmlNode | null>((n, name) => n?.children.find((c) => c.name === name) ?? null, node ?? null);
export const all = (node: XmlNode | null | undefined, name: string): XmlNode[] => node?.children.filter((c) => c.name === name) ?? [];
export function* walk(node: XmlNode): Generator<XmlNode> {
  yield node;
  for (const c of node.children) yield* walk(c);
}
export function num(node: XmlNode | null | undefined, name: string, fallback: number): number;
export function num(node: XmlNode | null | undefined, name: string, fallback?: null): number | null;
export function num(node: XmlNode | null | undefined, name: string, fallback: number | null = null): number | null {
  const text = node?.attrs[name];
  if (text === undefined) return fallback;
  // Percentages are written as 50000 or as 50%.
  const value = text.endsWith("%") ? Number.parseFloat(text) * 1000 : Number(text);
  return Number.isFinite(value) ? value : fallback;
}
export const flag = (node: XmlNode | null | undefined, name: string): boolean | null => {
  const text = node?.attrs[name];
  return text === undefined ? null : text === "1" || text === "true" || text === "on";
};

// Writing

// eslint-disable-next-line no-control-regex -- XML cannot contain these characters at all.
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
export const escapeXml = (text: string) =>
  text.replace(FORBIDDEN, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** An element. Attributes that are null and children that are false are left out. */
export function xml(name: string, attrs: Record<string, string | number | null> = {}, ...children: (string | false | null)[]): string {
  const head = Object.entries(attrs).map(([k, v]) => (v === null ? "" : ` ${k}="${escapeXml(String(v))}"`)).join("");
  const body = children.filter(Boolean).join("");
  return body ? `<${name}${head}>${body}</${name}>` : `<${name}${head}/>`;
}
export const xmlFile = (root: string) => new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${root}`);
