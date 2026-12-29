/** Colors, fills and lines of Office files. */
import type { Paint, Shadow, Stroke } from "../model";
import { clamp } from "../geometry";
import { all, find, num, walk, type XmlNode } from "./xml";

export interface Rgba { color: string; opacity: number }

export interface Theme {
  colors: ReadonlyMap<string, string>;
  /** Fonts for headings and texts. */
  major: FontPair;
  minor: FontPair;
  /** Widths of the line styles, in EMU. */
  lines: number[];
}
export interface FontPair { latin: string; japanese: string }

/** Where a color is looked up. `own` stands for the color a style was asked for. */
export interface Palette { theme: Theme; map: Readonly<Record<string, string>>; own?: Rgba | null }

const PRESETS: Record<string, string> = {
  black: "#000000", white: "#FFFFFF", red: "#FF0000", green: "#008000", blue: "#0000FF", yellow: "#FFFF00", cyan: "#00FFFF", magenta: "#FF00FF",
  gray: "#808080", grey: "#808080", ltGray: "#D3D3D3", dkGray: "#A9A9A9", orange: "#FFA500", purple: "#800080", brown: "#A52A2A", pink: "#FFC0CB", navy: "#000080", teal: "#008080", lime: "#00FF00", silver: "#C0C0C0", maroon: "#800000", olive: "#808000",
};

const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const parse = (color: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) / 255) as [number, number, number];

function toHsl([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** The color inside of an element such as solidFill. */
export function colorIn(node: XmlNode | null | undefined, palette: Palette): Rgba | null {
  const c = node?.children.find((x) => x.name.endsWith("Clr"));
  if (!c) return null;
  const val = c.attrs.val ?? "";
  let base: string | undefined;
  let opacity = 1;
  if (c.name === "srgbClr") base = `#${val}`;
  else if (c.name === "sysClr") base = `#${c.attrs.lastClr ?? (val === "window" ? "FFFFFF" : "000000")}`;
  else if (c.name === "prstClr") base = PRESETS[val] ?? "#808080";
  else if (c.name === "scrgbClr") base = hex([num(c, "r", 0), num(c, "g", 0), num(c, "b", 0)].map((v) => gamma(v / 100_000)));
  else if (c.name === "hslClr") base = hex(fromHsl(num(c, "hue", 0) / 21_600_000, num(c, "sat", 0) / 100_000, num(c, "lum", 0) / 100_000));
  else if (val === "phClr") ({ color: base, opacity } = palette.own ?? { color: "#000000", opacity: 1 });
  else base = palette.theme.colors.get(palette.map[val] ?? val);
  if (!base || !/^#[0-9a-f]{6}$/i.test(base)) return null;
  let rgb = parse(base);
  for (const m of c.children) {
    const v = num(m, "val", 100_000) / 100_000;
    if (m.name === "alpha") opacity = v;
    else if (m.name === "shade") rgb = rgb.map((x) => gamma(linear(x) * v)) as typeof rgb;
    else if (m.name === "tint") rgb = rgb.map((x) => gamma(1 - (1 - linear(x)) * v)) as typeof rgb;
    else if (/^(lum|sat|hue)(Mod|Off)$/.test(m.name)) {
      const hsl = toHsl(rgb);
      const i = m.name.startsWith("hue") ? 0 : m.name.startsWith("sat") ? 1 : 2;
      const value = hsl[i] as number;
      hsl[i] = m.name.endsWith("Mod") ? value * v : value + (i === 0 ? num(m, "val", 0) / 21_600_000 : v);
      rgb = fromHsl(((hsl[0] % 1) + 1) % 1, clamp(hsl[1], 0, 1), clamp(hsl[2], 0, 1));
    }
  }
  return { color: hex(rgb), opacity: clamp(opacity, 0, 1) };
}

const isFill = (n: XmlNode) => /^(no|solid|grad|blip|patt|grp)Fill$/.test(n.name);
export const fillElement = (node: XmlNode | null | undefined): XmlNode | null => node?.children.find(isFill) ?? null;

/** Undefined when nothing is said about it, null for no fill. Pictures are left to the caller. */
export function paintOf(fill: XmlNode | null, palette: Palette): Paint | null | undefined {
  if (!fill || fill.name === "grpFill") return undefined;
  if (fill.name === "solidFill") {
    const c = colorIn(fill, palette);
    return c && { type: "solid", ...c };
  }
  if (fill.name === "pattFill") {
    const c = colorIn(find(fill, "bgClr"), palette) ?? colorIn(find(fill, "fgClr"), palette);
    return c && { type: "solid", ...c };
  }
  if (fill.name !== "gradFill") return null;
  const stops = all(find(fill, "gsLst"), "gs")
    .flatMap((g) => {
      const c = colorIn(g, palette);
      return c ? [{ offset: clamp(num(g, "pos", 0) / 100_000, 0, 1), ...c }] : [];
    })
    .sort((a, b) => a.offset - b.offset);
  const [first] = stops;
  if (!first) return null;
  // One opacity for all of it. The average is close enough.
  const opacity = stops.reduce((sum, s) => sum + s.opacity, 0) / stops.length;
  if (stops.length === 1) return { type: "solid", color: first.color, opacity };
  return { type: "linear", angle: num(find(fill, "lin"), "ang", 5_400_000) / 60_000, stops: stops.slice(0, 16).map(({ offset, color }) => ({ offset, color })), opacity };
}

/** Undefined when nothing is said about it. */
export function strokeOf(ln: XmlNode | null, palette: Palette, scale: number, fallback: Stroke | null): Stroke | null | undefined {
  if (!ln) return undefined;
  const fill = fillElement(ln);
  if (fill?.name === "noFill") return null;
  const paint = paintOf(fill, palette);
  const width = num(ln, "w");
  if (!paint && !fallback) return undefined;
  const { color, opacity } = paint?.type === "solid" ? paint : { color: paint?.stops[0]?.color ?? fallback?.color ?? "#000000", opacity: paint?.opacity ?? fallback?.opacity ?? 1 };
  return { color, opacity, width: clamp(width === null ? (fallback?.width ?? 9525 * scale) : width * scale, 0, 500) };
}

const tidy = (v: number) => Math.round(v * 100) / 100;

export function shadowOf(props: XmlNode | null, palette: Palette, scale: number): Shadow | null {
  const node = find(props, "effectLst", "outerShdw");
  const c = colorIn(node, palette);
  if (!node || !c) return null;
  const angle = (num(node, "dir", 0) / 60_000) * (Math.PI / 180);
  const distance = num(node, "dist", 0) * scale;
  return { ...c, x: clamp(tidy(Math.cos(angle) * distance), -500, 500), y: clamp(tidy(Math.sin(angle) * distance), -500, 500), blur: clamp(num(node, "blurRad", 0) * scale, 0, 200) };
}

export function readTheme(root: XmlNode | null): Theme {
  const colors = new Map<string, string>();
  const empty: Palette = { theme: { colors, major: { latin: "", japanese: "" }, minor: { latin: "", japanese: "" }, lines: [] }, map: {} };
  const elements = find(root, "themeElements");
  for (const c of find(elements, "clrScheme")?.children ?? []) {
    const value = colorIn(c, empty);
    if (value) colors.set(c.name, value.color);
  }
  const font = (kind: string): FontPair => {
    const node = find(elements, "fontScheme", kind);
    const own = find(node, "ea")?.attrs.typeface;
    return { latin: find(node, "latin")?.attrs.typeface ?? "", japanese: own || (all(node, "font").find((f) => f.attrs.script === "Jpan")?.attrs.typeface ?? "") };
  };
  return { colors, major: font("majorFont"), minor: font("minorFont"), lines: all(find(elements, "fmtScheme", "lnStyleLst"), "ln").map((l) => num(l, "w", 9525)) };
}

export const hasPicture = (node: XmlNode): boolean => [...walk(node)].some((n) => n.name === "blip");
