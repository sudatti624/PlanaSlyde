import { CanvasTextMetrics } from "pixi.js";
import { partsOfLine } from "@/engine/animation";
import { APP_FONT } from "@/engine/fonts";
import type { Rect } from "@/engine/geometry";
import type { TableNode, TextNode, TextStyle } from "@/engine/model";
import { cellFill, cellOf, cellRange, cellText, rangeRect, tableLines, visibleCells, type CellAddress } from "@/engine/table";
import { breakParagraph, listMarkers, MARKER_LETTERS } from "@/engine/textLayout";
import { styledRuns, type StyledRun } from "@/engine/richText";
import type { Painter } from "@/engine/pdfCanvas";

/** Latin glyphs come from Inter, everything it lacks falls back to Noto Sans JP. */
const APP_FONTS = ["Inter Variable", "Noto Sans JP Variable", "sans-serif"];
/** The fonts of the app also stand in for characters and whole fonts that are missing. */
export const fontFamilies = (name: string) => (name === APP_FONT ? APP_FONTS : [name, ...APP_FONTS]);

const quote = (family: string) => (family === "sans-serif" ? family : `"${family}"`);
export const cssFontFamily = ({ fontFamily }: Pick<TextStyle, "fontFamily">) => fontFamilies(fontFamily).map(quote).join(", ");
type FontStyle = Pick<TextStyle, "fontFamily" | "fontWeight" | "italic" | "fontSize">;
export const cssFont = (style: FontStyle, size = style.fontSize) => `${style.italic ? "italic " : ""}${style.fontWeight} ${size}px ${cssFontFamily(style)}`;

/** The other way round. */
export function readFont(font: string): FontStyle {
  const [, italic, weight, size, first = ""] = /^(italic )?(\d+) ([\d.]+)px "([^"]*)"/.exec(font) ?? [];
  return { italic: italic !== undefined, fontWeight: Number(weight), fontSize: Number(size), fontFamily: first === APP_FONTS[0] ? APP_FONT : first };
}

type FontText = Pick<TextNode, "text" | "style">;

/** Everything that is drawn, including the markers of a list. */
const glyphs = ({ text, style }: FontText) => (style.list === "none" ? text : text + MARKER_LETTERS);

/** Web fonts are split by character range, so availability depends on the text. */
export const fontsReady = (node: FontText) => document.fonts.check(cssFont(node.style, 16), glyphs(node));

export async function loadFonts(nodes: Iterable<FontText>): Promise<void> {
  const pending = [...nodes].filter((n) => !fontsReady(n)).map((n) => document.fonts.load(cssFont(n.style, 16), glyphs(n)));
  // A font that fails to load falls back to a system font.
  await Promise.allSettled(pending);
  if (pending.length > 0) layouts.clear();
}

/** Space between a marker and its text, in font sizes. */
const MARKER_GAP = 0.5;
/** Below the baseline and in thickness, in font sizes. */
const UNDERLINE = { offset: 0.12, thickness: 0.07 } as const;

let context: CanvasRenderingContext2D | null = null;
let currentLetters = "";

/** Width in the given style, without the space after the last letter. */
function measureWith(style: TextStyle): (text: string) => number {
  context ??= document.createElement("canvas").getContext("2d");
  const ctx = context;
  if (!ctx) throw new Error("2D canvas is not available");
  const font = cssFont(style);
  const key = `${font}|${style.letterSpacing}`;
  return (s) => {
    if (!s) return 0;
    // Setting a font is slow, and nearly always it is the same one.
    if (currentLetters !== key) {
      ctx.font = font;
      ctx.letterSpacing = `${style.letterSpacing}px`;
      currentLetters = key;
    }
    return ctx.measureText(s).width - style.letterSpacing;
  };
}

type Letters = Pick<TextNode, "text" | "style" | "spans">;

/** Width of a part of the text, whose letters may differ. */
function measureParts(node: Letters): (start: number, end: number) => number {
  const usual = measureWith(node.style);
  if (node.spans.length === 0) return (start, end) => usual(node.text.slice(start, end));
  const { letterSpacing } = node.style;
  return (start, end) => styledRuns(node, start, end).reduce((sum, r, i) => sum + (i > 0 ? letterSpacing : 0) + measureWith(r.style)(node.text.slice(r.start, r.end)), 0);
}

/** For texts of a single line. */
export function textWidth(style: TextStyle): (text: string) => number {
  const known = new Map<string, number>();
  return (text) => {
    let width = known.get(text);
    if (width === undefined) known.set(text, (width = measureWith(style)(text)));
    return width;
  };
}

/** `indent`: the room on the left that a list keeps free for its marker. */
interface Line { text: string; start: number; marker: string | null; indent: number }
interface Layout {
  lines: Line[];
  /** By paragraph. */
  indents: number[];
  height: number;
  /** All letters look the same, and all lines begin at the same place. */
  plain: boolean;
}

/** Typing into a large table lays out every cell again, and nearly all of them are as before. */
const layouts = new Map<string, Layout>();
const MAX_LAYOUTS = 6000;
// Widths change when a font arrives in place of a substitute.
if (typeof document !== "undefined") document.fonts.addEventListener("loadingdone", () => layouts.clear());
export interface PlacedRun { text: string; x: number; width: number; style: TextStyle }
export interface PlacedLine { text: string; start: number; x: number; width: number; indent: number; runs: PlacedRun[]; marker: PlacedRun | null }

export function layoutText(node: TextNode): Layout {
  const { style } = node;
  const key = [cssFont(style), style.lineHeight, style.letterSpacing, style.list, node.width, node.spans.length > 0 ? JSON.stringify(node.spans) : "", node.levels.join(), node.text].join("|");
  let layout = layouts.get(key);
  if (!layout) {
    if (layouts.size >= MAX_LAYOUTS) layouts.clear();
    layouts.set(key, (layout = layOut(node)));
  }
  return layout;
}

function layOut(node: TextNode): Layout {
  const { style, text } = node;
  const measure = measureParts(node);
  const measureMarker = measureWith(style);
  const paragraphs: { text: string; start: number }[] = [];
  let at = 0;
  for (const m of text.matchAll(/\r\n?|\n/g)) {
    paragraphs.push({ text: text.slice(at, m.index), start: at });
    at = m.index + m[0].length;
  }
  paragraphs.push({ text: text.slice(at), start: at });
  const markers = listMarkers(paragraphs.map((p) => p.text), style.list, node.levels);
  const widest = markers.reduce((w, m) => Math.max(w, measureMarker(m ?? "")), 0);
  const step = widest > 0 ? widest + style.fontSize * MARKER_GAP : 0;
  const indents = paragraphs.map((_, i) => step * (1 + (node.levels[i] ?? 0)));
  const lines = paragraphs.flatMap(({ text: own, start }, i) => {
    const indent = indents[i] ?? 0;
    return breakParagraph(own, Math.max(1, node.width - indent), (a, b) => measure(start + a, start + b))
      .map((part, k): Line => ({ text: own.slice(part.start, part.end), start: start + part.start, indent, marker: k === 0 ? (markers[i] ?? null) : null }));
  });
  return { lines, indents, height: lines.length * style.fontSize * style.lineHeight, plain: node.spans.length === 0 && indents.every((v) => v === indents[0]) };
}

/** The lines as they are drawn, with their place inside of the box. */
export function measureLines(node: TextNode): PlacedLine[] {
  const { lines } = layoutText(node);
  const { style } = node;
  const measure = measureParts(node);
  return lines.map(({ text, marker, start, indent }) => {
    const width = measure(start, start + text.length);
    const x = indent + (style.align === "left" ? 0 : (node.width - indent - width) * (style.align === "center" ? 0.5 : 1));
    let left = x;
    const runs = styledRuns(node, start, start + text.length).map((r: StyledRun): PlacedRun => {
      const run = { text: node.text.slice(r.start, r.end), x: left, width: measure(r.start, r.end), style: r.style };
      left += run.width + style.letterSpacing;
      return run;
    });
    const markerWidth = measureWith(style)(marker ?? "");
    return { text, start, x, width, indent, runs, marker: marker === null ? null : { text: marker, width: markerWidth, x: x - style.fontSize * MARKER_GAP - markerWidth, style } };
  });
}

/** From the top of a line to its baseline, exactly where PixiJS puts it. */
function baselineOf(style: TextStyle): number {
  const { ascent, fontSize } = CanvasTextMetrics.measureFont(cssFont(style));
  return Math.max(0, (style.fontSize * style.lineHeight - fontSize) / 2) + ascent;
}

/** The lines below the text, inside of its box. */
export function underlines(node: TextNode): (Rect & { color: string })[] {
  if (!node.style.underline && !node.spans.some((s) => s.style.underline)) return [];
  const { fontSize, lineHeight, letterSpacing } = node.style;
  const top = baselineOf(node.style) + fontSize * UNDERLINE.offset;
  return measureLines(node).flatMap(({ runs }, i) => runs.flatMap(({ x, width, style }, k) =>
    // Up to the next letters, so that there is no gap in between.
    (style.underline && width > 0 ? [{ x, y: i * fontSize * lineHeight + top, width: width + (runs[k + 1]?.style.underline ? letterSpacing : 0), height: fontSize * UNDERLINE.thickness, color: style.color }] : [])));
}

/** Draws the letters exactly where PixiJS puts them: in the current color, or each in its `own`. */
export function paintLetters(ctx: Painter, node: TextNode, lineWidth: number, own = false, underlined = true): void {
  const { fontSize, lineHeight, letterSpacing } = node.style;
  ctx.letterSpacing = `${letterSpacing}px`;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  measureLines(node).forEach(({ runs, marker }, i) => {
    for (const { text, x, style } of marker ? [marker, ...runs] : runs) {
      const y = i * fontSize * lineHeight + baselineOf(style);
      ctx.font = cssFont(style);
      if (own) ctx.fillStyle = style.color;
      if (lineWidth > 0) ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
  });
  if (!underlined) return;
  const edge = lineWidth / 2;
  for (const { x, y, width, height, color } of underlines(node)) {
    if (own) ctx.fillStyle = color;
    ctx.fillRect(x - edge, y - edge, width + lineWidth, height + lineWidth);
  }
}

const MAX_PARTS = 500;

/**
 * Where the lines, words or letters of a text are. They tile its picture without gaps, so
 * that they look like the text itself as long as nothing moves. Those at the edges reach
 * out by `margin`.
 */
export function textParts(node: TextNode, unit: "line" | "word" | "letter", margin: number): Rect[] {
  const height = node.style.fontSize * node.style.lineHeight;
  const measure = measureParts(node);
  const lines = measureLines(node);
  const pieces = lines.map(({ text }) => partsOfLine(text, unit));
  // Nobody can follow that many. Larger parts look better then, and cost less.
  if (unit !== "line" && pieces.reduce((n, p) => n + p.length, 0) > MAX_PARTS) return textParts(node, unit === "letter" ? "word" : "line", margin);
  const parts: Rect[] = [];
  lines.forEach(({ x, start }, i) => {
    const y = i === 0 ? -margin : i * height;
    const bottom = i === lines.length - 1 ? node.height + margin : (i + 1) * height;
    const own = pieces[i] ?? [];
    let left = -margin;
    own.forEach(({ end }, k) => {
      const right = k === own.length - 1 ? node.width + margin : x + measure(start, start + end) + node.style.letterSpacing;
      parts.push({ x: left, y, width: Math.max(0, right - left), height: bottom - y });
      left = right;
    });
  });
  return parts;
}

/** The text of a cell where it is drawn, in the coordinates of the table. */
export function placeCell(table: TableNode, at: CellAddress): TextNode {
  const text = cellText(table, at);
  const { height } = layoutText(text);
  const place = { top: 0, middle: 0.5, bottom: 1 }[cellOf(table, at).valign ?? table.valign];
  return { ...text, y: text.y + (text.height - height) * place, height };
}
export const placeCells = (table: TableNode): TextNode[] =>
  visibleCells(table).filter((at) => cellOf(table, at).text !== "").map((at) => placeCell(table, at));

/** The backgrounds of the cells, in the coordinates of the table. */
export const cellAreas = (table: TableNode): (Rect & { color: string })[] =>
  visibleCells(table).flatMap((at) => {
    const color = cellFill(table, at);
    return color === null ? [] : [{ ...rangeRect(table, cellRange(table, at)), color }];
  });

/** The borders as filled areas that meet in the corners. */
export function borderAreas(table: TableNode): Rect[] {
  const width = table.border?.width ?? 0;
  if (width <= 0) return [];
  return tableLines(table).map(({ x1, y1, x2, y2 }) => ({ x: x1 - width / 2, y: y1 - width / 2, width: x2 - x1 + width, height: y2 - y1 + width }));
}

/** Draws the texts of all cells, each in its own color unless one is given. */
export function paintCells(ctx: Painter, table: TableNode, own: boolean): void {
  for (const text of placeCells(table)) {
    ctx.save();
    ctx.translate(text.x, text.y);
    paintLetters(ctx, text, 0, own);
    ctx.restore();
  }
}

/** The areas behind the text, inside of its box. */
export function textBackdrop(node: TextNode): Rect[] {
  const { background, fontSize, lineHeight } = node.style;
  if (!background) return [];
  const { padding: p, fit } = background;
  if (fit === "box") return [{ x: -p, y: -p, width: node.width + p * 2, height: node.height + p * 2 }];
  const height = fontSize * lineHeight;
  // The markers need the background as well: their color may be unreadable without it.
  return measureLines(node).flatMap(({ width, x, indent }, i) =>
    (width > 0 ? [{ x: x - indent - p, y: i * height, width: width + indent + p * 2, height }] : []));
}
