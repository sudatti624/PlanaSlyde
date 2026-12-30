/** Takes SVG files apart into outlines. Texts, pictures, masks and filters cannot be carried over. */
import type { Point } from "./geometry";
import type { Paint, SubPath } from "./model";
import { ellipsePath, mapPath, parsePath, polygonPath, rectPath } from "./path";
import { parseXml, walk, type XmlNode } from "./pptx/xml";
import { svgSize } from "./svg";

export interface SvgShape { name: string; paths: SubPath[]; fill: Paint | null; stroke: { color: string; opacity: number; width: number } | null; fillRule: "nonzero" | "evenodd" }
export interface SvgShapes { width: number; height: number; shapes: SvgShape[]; lost: number }
/** Reads any color that CSS knows. */
export type ReadColor = (css: string) => { color: string; opacity: number } | null;

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

function readTransform(text: string | undefined): Matrix {
  let out = IDENTITY;
  for (const [, name = "", list = ""] of (text ?? "").matchAll(/(?<![a-zA-Z])([a-zA-Z]+)\s*\(([^()]*)\)/g)) {
    const v = list.trim().split(/[\s,]+/).map(Number);
    const [a = 0, b, c, d = 0, e = 0, f = 0] = v;
    if (v.some((n) => !Number.isFinite(n))) continue;
    const angle = (a * Math.PI) / 180;
    if (name === "matrix") out = multiply(out, [a, b ?? 0, c ?? 0, d, e, f]);
    else if (name === "translate") out = multiply(out, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === "scale") out = multiply(out, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === "skewX") out = multiply(out, [1, 0, Math.tan(angle), 1, 0, 0]);
    else if (name === "skewY") out = multiply(out, [1, Math.tan(angle), 0, 1, 0, 0]);
    else if (name === "rotate") {
      const turn: Matrix = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
      out = multiply(multiply(multiply(out, [1, 0, 0, 1, b ?? 0, c ?? 0]), turn), [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)]);
    }
  }
  return out;
}

const INHERITED = ["fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "fill-rule", "color", "visibility"] as const;
type Style = Record<string, string>;

const declarations = (text: string): Style =>
  Object.fromEntries(text.split(";").flatMap((d) => {
    const at = d.indexOf(":");
    return at < 0 ? [] : [[d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).replace(/!important/i, "").trim()]];
  }));

/** Drawing programs only use simple selectors: a class, a name, an element. The expressions never try the same
 * letters again from another place, because files of other people could then keep the app busy for minutes. */
function readRules(root: XmlNode): { selector: string; style: Style }[] {
  const css = [...walk(root)].filter((n) => n.name === "style").map((n) => n.text).join("\n").replace(/\/\*(?:[\s\S]*?\*\/|[\s\S]*$)/g, "").replace(/<!\[CDATA\[|\]\]>/g, "");
  return [...css.matchAll(/(?<![^{}])([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors = "", body = ""]) => selectors.split(",").map((s) => ({ selector: s.trim(), style: declarations(body) })));
}

const number = (text: string | undefined, fallback = 0) => {
  const v = Number.parseFloat(text ?? "");
  return Number.isFinite(v) ? v : fallback;
};
const part = (text: string | undefined) => (text === undefined ? 1 : Math.min(1, Math.max(0, number(text, 1) / (text.trim().endsWith("%") ? 100 : 1))));

/** Null for elements that are no outlines. */
export function outline(n: Pick<XmlNode, "name" | "attrs">): SubPath[] | null {
  const v = (name: string, fallback = 0) => number(n.attrs[name], fallback);
  const list = () => {
    const values = (n.attrs.points ?? "").trim().split(/[\s,]+/).map(Number);
    return Array.from({ length: Math.floor(values.length / 2) }, (_, i) => ({ x: values[i * 2] ?? 0, y: values[i * 2 + 1] ?? 0 })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  };
  switch (n.name) {
    case "path": return parsePath(n.attrs.d ?? "");
    case "circle": return [ellipsePath(v("cx"), v("cy"), v("r"), v("r"))];
    case "ellipse": return [ellipsePath(v("cx"), v("cy"), v("rx"), v("ry"))];
    case "line": return [polygonPath([{ x: v("x1"), y: v("y1") }, { x: v("x2"), y: v("y2") }], false)];
    case "polyline": return [polygonPath(list(), false)];
    case "polygon": return [polygonPath(list())];
    case "rect": {
      const [w, h] = [v("width"), v("height")];
      const rx = Math.min(w / 2, v("rx", v("ry")));
      const ry = Math.min(h / 2, v("ry", v("rx")));
      return w > 0 && h > 0 ? [rectPath({ x: v("x"), y: v("y"), width: w, height: h }, [rx, rx, rx, rx], [ry, ry, ry, ry])] : [];
    }
    default: return null;
  }
}

const MAX_ELEMENTS = 20_000;
/** Elements that draw nothing by themselves. */
const SILENT = new Set(["defs", "style", "title", "desc", "metadata", "linearGradient", "radialGradient", "clipPath", "mask", "pattern", "symbol", "marker", "filter", "script", "namedview"]);

export function readSvgShapes(source: string, readColor: ReadColor): SvgShapes {
  const svg = parseXml(source.replace(/^\uFEFF/, "").replace(/<!DOCTYPE[^<>[]*>/i, ""));
  if (svg.name !== "svg") throw new Error("not an SVG");
  const rules = readRules(svg);
  const ids = new Map([...walk(svg)].flatMap((n) => (n.attrs.id ? [[n.attrs.id, n] as const] : [])));
  const { width, height } = svgSize(svg.attrs.width ?? null, svg.attrs.height ?? null, svg.attrs.viewBox ?? null);
  const box = (svg.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  const [bx = 0, by = 0, bw = 0, bh = 0] = box.length === 4 && box.every(Number.isFinite) ? box : [0, 0, width, height];
  const fit = bw > 0 && bh > 0 ? Math.min(width / bw, height / bh) : 1;
  const base: Matrix = [fit, 0, 0, fit, (width - bw * fit) / 2 - bx * fit, (height - bh * fit) / 2 - by * fit];
  const out: SvgShapes = { width, height, shapes: [], lost: 0 };

  const styleOf = (n: XmlNode): Style => {
    const classes = (n.attrs.class ?? "").split(/\s+/);
    const matched = rules.filter(({ selector: s }) => s === n.name || (s.startsWith(".") && classes.includes(s.slice(1))) || (s.startsWith("#") && s.slice(1) === n.attrs.id));
    return Object.assign({}, n.attrs, ...matched.map((r) => r.style), declarations(n.attrs.style ?? "")) as Style;
  };

  const paintOf = (value: string, style: Style, opacity: number): Paint | null => {
    const link = /^url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value);
    if (link) {
      let gradient = ids.get(link[1] ?? "");
      const own = gradient;
      for (let i = 0; i < 8 && gradient && !gradient.children.some((c) => c.name === "stop"); i++) gradient = ids.get((gradient.attrs.href ?? gradient.attrs["xlink:href"] ?? "").replace(/^#/, ""));
      const stops = (gradient?.children ?? []).filter((c) => c.name === "stop").flatMap((c) => {
        const s = styleOf(c);
        const color = readColor(s["stop-color"] ?? "#000000");
        const offset = part(c.attrs.offset ?? "0");
        return color ? [{ offset, color: color.color }] : [];
      });
      const [first] = stops;
      if (!own || !first) return null;
      if (own.name !== "linearGradient" || stops.length < 2) return { type: "solid", color: first.color, opacity };
      const coordinate = (name: string, fallback: string) => number(own.attrs[name] ?? fallback) / ((own.attrs[name] ?? fallback).endsWith("%") ? 100 : 1);
      const m = readTransform(own.attrs.gradientTransform);
      const [a, b] = [apply(m, { x: coordinate("x1", "0%"), y: coordinate("y1", "0%") }), apply(m, { x: coordinate("x2", "100%"), y: coordinate("y2", "0%") })];
      return { type: "linear", angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, stops: stops.slice(0, 16), opacity };
    }
    if (value === "none" || value === "transparent") return null;
    const color = readColor(value.toLowerCase() === "currentcolor" ? (style.color ?? "#000000") : value);
    return color && { type: "solid", color: color.color, opacity: opacity * color.opacity };
  };

  let visited = 0;
  const visit = (n: XmlNode, matrix: Matrix, inherited: Style, opacity: number, depth: number): void => {
    // References can multiply each other.
    if (SILENT.has(n.name) || depth > 64 || ++visited > MAX_ELEMENTS) return;
    const own = styleOf(n);
    if (own.display === "none") return;
    const style: Style = { ...inherited };
    for (const key of INHERITED) if (own[key] !== undefined && own[key] !== "inherit") style[key] = own[key];
    const seen = opacity * part(own.opacity);
    const m = multiply(matrix, readTransform(n.attrs.transform));
    if (own["clip-path"] || own.mask || own.filter) out.lost++;
    if (n.name === "use") {
      const target = ids.get((n.attrs.href ?? n.attrs["xlink:href"] ?? "").replace(/^#/, ""));
      const moved = multiply(m, [1, 0, 0, 1, number(n.attrs.x), number(n.attrs.y)]);
      if (target) for (const c of target.name === "symbol" ? target.children : [target]) visit(c, moved, style, seen, depth + 8);
      return;
    }
    if (["g", "svg", "a", "switch"].includes(n.name)) {
      for (const c of n.children) visit(c, m, style, seen, depth + 1);
      return;
    }
    const paths = outline(n);
    if (!paths) {
      out.lost++;
      return;
    }
    if (style.visibility === "hidden" || paths.length === 0) return;
    const fill = n.name === "line" ? null : paintOf(style.fill ?? "#000000", style, seen * part(style["fill-opacity"]));
    const line = style.stroke ? paintOf(style.stroke, style, seen * part(style["stroke-opacity"])) : null;
    const strokeWidth = number(style["stroke-width"], 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const stroke = line && strokeWidth > 0 ? { color: line.type === "solid" ? line.color : (line.stops[0]?.color ?? "#000000"), opacity: line.opacity, width: Math.min(500, strokeWidth) } : null;
    if (!fill && !stroke) return;
    out.shapes.push({ name: n.attrs.id ?? "", paths: mapPath(paths, (p) => apply(m, p)), fill, stroke, fillRule: style["fill-rule"] === "evenodd" ? "evenodd" : "nonzero" });
  };
  visit({ ...svg, attrs: { ...svg.attrs, transform: "" } }, base, {}, 1, 0);
  return out;
}
