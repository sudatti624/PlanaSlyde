/**
 * The outlines of letters for PDF files. HarfBuzz places them, as it does in the web view.
 * Whatever comes out wider or narrower than on screen is refused, and so are letters from
 * fonts that nobody knows, such as emoji. Those become pictures.
 */
import * as hb from "harfbuzzjs";
import { decompress } from "brotli/decompress";
import type { FontFile } from "@/engine/fonts";
import type { Glyph } from "@/engine/pdfCanvas";
import { readWoff2 } from "@/engine/woff2";
import type { TextNode, TextStyle } from "@/engine/model";
import { MARKER_LETTERS } from "@/engine/textLayout";
import { cssFont, fontFamilies } from "./text";

export type ReadFont = (family: string, weight: number, italic: boolean) => Promise<FontFile | null | undefined>;

interface Face { face: hb.Face; upem: number; axes: ReadonlySet<string>; bold: boolean; slanted: boolean; outlines: Map<string, Map<number, string>>; fonts: Map<string, hb.Font> }
/** A font of the app comes in slices, each for some of the characters. */
interface Slice { has: (code: number) => boolean; url: string; face: Face | null }

/** How far the web view slants letters that have no italics of their own. */
const SLANT = 0.25;
/** Share of the size that made up bold letters gain, for small and for large ones. */
const BOLD = { small: 9, large: 36, smallGain: 1 / 24, largeGain: 1 / 32 } as const;
/** By how much such letters become wider at most, as a share of the size. */
const MADE_UP_WIDTH = 0.05;
/** Tables whose glyphs have colors of their own. */
const COLORED = ["COLR", "CBDT", "sbix", "SVG "];
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\u202a-\u202e\u2066-\u2069]/u;
const EMOJI = /\p{Emoji_Presentation}|\ufe0f/u;
const JOINS_ANY_FONT = /^(?:[\u200b-\u200d\u2060]|[\ufe00-\ufe0e])$/;

const clean = (text: string) => text.replace(/[\t\n\v\f\r]/g, " ");
const keyOf = (style: Pick<TextStyle, "fontFamily" | "fontWeight" | "italic">) => `${style.fontFamily}|${style.fontWeight}|${style.italic}`;

/** Where the tables of a font begin, by name. */
function tablesOf(data: Uint8Array, index: number): Map<string, number> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  const start = tag(0) === "ttcf" ? view.getUint32(12 + index * 4) : 0;
  return new Map(Array.from({ length: view.getUint16(start + 4) }, (_, i) => [tag(start + 12 + i * 16), view.getUint32(start + 12 + i * 16 + 8)]));
}

/** Fonts can forbid that documents contain them, or allow it only as pictures. */
export function mayOutline(data: Uint8Array, index: number): boolean {
  const tables = tablesOf(data, index);
  if (COLORED.some((t) => tables.has(t))) return false;
  const at = tables.get("OS/2");
  if (at === undefined) return true;
  const rights = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(at + 8);
  return (rights & 0xf) !== 2 && (rights & 0x200) === 0;
}

function openFace({ data, index, bold, slanted }: FontFile): Face | null {
  if (!mayOutline(data, index)) return null;
  const face = new hb.Face(new hb.Blob(data), index);
  return { face, upem: face.upem, axes: new Set(Object.keys(face.getAxisInfos())), bold, slanted, outlines: new Map(), fonts: new Map() };
}

function ranges(text: string): (code: number) => boolean {
  const list = text.split(",").map((part) => {
    const [, from = "", to] = /^\s*U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part) ?? [];
    return [parseInt(from.replace(/\?/g, "0"), 16), parseInt(to ?? from.replace(/\?/g, "f"), 16)] as const;
  });
  return (code) => list.some(([from, to]) => code >= from && code <= to);
}

/** The slices of the app fonts by family, as the style sheet lists them. */
function readSlices(): Map<string, Slice[]> {
  const found = new Map<string, Slice[]>();
  for (const sheet of document.styleSheets)
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const read = (name: string) => rule.style.getPropertyValue(name);
      const source = /url\(["']?([^"')]+)["']?\)/.exec(read("src"))?.[1];
      if (!source || /italic|oblique/.test(read("font-style"))) continue;
      const family = read("font-family").replace(/^["']|["']$/g, "");
      const range = read("unicode-range");
      const slices = found.get(family) ?? [];
      slices.push({ has: range ? ranges(range) : () => true, url: new URL(source, sheet.href ?? document.baseURI).href, face: null });
      found.set(family, slices);
    }
  // Where several slices have a character, the last one counts.
  for (const slices of found.values()) slices.reverse();
  return found;
}

export class Outliner {
  private readonly slices = readSlices();
  /** By family, weight and slant. Null: not installed. Undefined: unknown, so that nothing can be said about its letters. */
  private readonly installed = new Map<string, Face | null | undefined>();
  private readonly context = document.createElement("canvas").getContext("2d");

  constructor(private readonly readFont: ReadFont) {}

  /** Loads the fonts for these texts. */
  async prepare(texts: Iterable<Pick<TextNode, "text" | "style">>): Promise<void> {
    const codes = new Set<number>();
    const styles = new Map<string, TextStyle>();
    for (const { text, style } of texts) {
      for (const c of style.list === "none" ? text : text + MARKER_LETTERS) codes.add(c.codePointAt(0) ?? 0);
      styles.set(keyOf(style), style);
    }
    const wanted = new Set<Slice>();
    for (const slices of this.slices.values())
      for (const code of codes) {
        const slice = slices.find((s) => s.has(code));
        if (slice && !slice.face) wanted.add(slice);
      }
    await Promise.all([
      ...[...wanted].map(async (slice) => {
        const response = await fetch(slice.url);
        if (!response.ok) throw new Error(`The font cannot be read: ${response.status}`);
        slice.face = openFace({ data: readWoff2(new Uint8Array(await response.arrayBuffer()), decompress), index: 0, bold: false, slanted: false });
      }),
      ...[...styles].map(async ([key, style]) => {
        const [name = ""] = fontFamilies(style.fontFamily);
        if (this.slices.has(name) || this.installed.has(key)) return;
        const file = await this.readFont(name, style.fontWeight, style.italic).catch((e: unknown) => void console.warn("The font cannot be read", e));
        this.installed.set(key, file ? (openFace(file) ?? undefined) : file);
      }),
    ]);
  }

  /** The letters of one line, from the left, in pixels. Null when they cannot be shown like on screen. */
  shape(text: string, style: Pick<TextStyle, "fontFamily" | "fontWeight" | "italic" | "fontSize">, letterSpacing: number): Glyph[] | null {
    const line = clean(text);
    if (line === "") return [];
    if (RIGHT_TO_LEFT.test(line) || EMOJI.test(line) || !this.context) return null;
    const { fontSize: size } = style;
    const parts: { face: Face; text: string }[] = [];
    for (const c of line) {
      const last = parts.at(-1);
      const face = last && JOINS_ANY_FONT.test(c) ? last.face : this.faceFor(c.codePointAt(0) ?? 0, style);
      if (!face) return null;
      if (last?.face === face) last.text += c;
      else parts.push({ face, text: c });
    }
    const glyphs: Glyph[] = [];
    let [x, letters] = [0, 0];
    // Extra space keeps letters from joining, on screen as well.
    const features = letterSpacing === 0 ? [] : ["liga", "clig", "dlig", "hlig"].map((tag) => new hb.Feature(tag, 0));
    /** How many letters come before each glyph. */
    const before: number[] = [];
    for (const part of parts) {
      const { face } = part;
      const look = `${style.fontWeight}|${face.axes.has("opsz") ? size : ""}`;
      const font = this.fontOf(face, look, style.fontWeight, size);
      const buffer = new hb.Buffer();
      buffer.addText(part.text);
      buffer.guessSegmentProperties();
      hb.shape(font, buffer, features);
      const scale = size / face.upem;
      let cluster = -1;
      for (const g of buffer.getGlyphInfosAndPositions()) {
        if (g.codepoint === 0) return null;
        if (g.cluster !== cluster) {
          if (cluster !== -1 || letters > 0) x += letterSpacing;
          letters++;
          cluster = g.cluster;
        }
        const slanted = face.slanted || (style.italic && this.isOwn(face));
        glyphs.push({ path: outlineOf(face, look, font, g.codepoint), x: x + (g.xOffset ?? 0) * scale, y: -(g.yOffset ?? 0) * scale, scale, slant: slanted ? SLANT : 0, bold: face.bold ? boldGain(size) : 0 });
        before.push(letters - 1);
        x += (g.xAdvance ?? 0) * scale;
      }
    }
    this.context.font = cssFont({ ...style });
    this.context.letterSpacing = `${letterSpacing}px`;
    const missing = this.context.measureText(line).width - letterSpacing - x;
    // Letters that the system makes bold also become a little wider.
    const wider = parts.some((p) => p.face.bold) ? letters * size * MADE_UP_WIDTH : 0;
    if (missing < -Math.max(1, x * 0.02) || missing > Math.max(1, x * 0.02) + wider) return null;
    // Widths are rounded on some screens. The letters share the rest.
    const share = letters > 1 ? missing / (letters - 1) : 0;
    return glyphs.map((g, i) => ({ ...g, x: g.x + share * (before[i] ?? 0) }));
  }

  private isOwn(face: Face): boolean {
    return [...this.slices.values()].some((slices) => slices.some((s) => s.face === face));
  }

  private faceFor(code: number, style: Pick<TextStyle, "fontFamily" | "fontWeight" | "italic">): Face | null {
    for (const name of fontFamilies(style.fontFamily)) {
      const slices = this.slices.get(name);
      if (slices) {
        const slice = slices.find((s) => s.has(code) && s.face && this.knows(s.face, code));
        if (slice) return slice.face;
      } else if (name !== "sans-serif") {
        const face = this.installed.get(keyOf(style));
        if (face === undefined) return null;
        if (face && this.knows(face, code)) return face;
      }
    }
    return null;
  }

  private knows(face: Face, code: number): boolean {
    return this.fontOf(face, "", 400, 16).nominalGlyph(code) !== undefined;
  }

  private fontOf(face: Face, look: string, weight: number, size: number): hb.Font {
    let font = face.fonts.get(look);
    if (!font) {
      font = new hb.Font(face.face);
      const variations = [...(face.axes.has("wght") ? [new hb.Variation("wght", weight)] : []), ...(face.axes.has("opsz") ? [new hb.Variation("opsz", size)] : [])];
      if (variations.length > 0) font.setVariations(variations);
      face.fonts.set(look, font);
    }
    return font;
  }
}

const boldGain = (size: number) => {
  const t = Math.min(1, Math.max(0, (size - BOLD.small) / (BOLD.large - BOLD.small)));
  return size * (BOLD.smallGain + (BOLD.largeGain - BOLD.smallGain) * t);
};

function outlineOf(face: Face, look: string, font: hb.Font, glyph: number): string {
  let known = face.outlines.get(look);
  if (!known) face.outlines.set(look, (known = new Map()));
  let path = known.get(glyph);
  if (path === undefined) known.set(glyph, (path = toPdf(font.glyphToPath(glyph))));
  return path;
}

/** From the commands of SVG to those of PDF, which has only cubic curves. */
export function toPdf(svg: string): string {
  const out: string[] = [];
  const n = (v: number) => String(Math.round(v * 10) / 10 + 0);
  let [x, y] = [0, 0];
  for (const [, command = "", values = ""] of svg.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const v = values.split(/[\s,]+/).filter(Boolean).map(Number);
    const [a = 0, b = 0, c = 0, d = 0] = v;
    if (command === "Z") out.push("h");
    else if (command === "Q") out.push(`${[x + ((a - x) * 2) / 3, y + ((b - y) * 2) / 3, c + ((a - c) * 2) / 3, d + ((b - d) * 2) / 3, c, d].map(n).join(" ")} c`);
    else out.push(`${v.map(n).join(" ")} ${command === "M" ? "m" : command === "L" ? "l" : "c"}`);
    if (v.length >= 2) [x, y] = [v.at(-2) ?? 0, v.at(-1) ?? 0];
  }
  return out.join("\n");
}
