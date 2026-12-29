import { CanvasTextMetrics } from "pixi.js";
import { partsOfLine } from "@/engine/animation";
import { APP_FONT } from "@/engine/fonts";
import type { Rect } from "@/engine/geometry";
import type { TableNode, TextNode, TextStyle } from "@/engine/model";
import { cellFill, cellOf, cellRange, cellText, rangeRect, tableLines, visibleCells, type CellAddress } from "@/engine/table";
import { breakLines, listMarkers, splitParagraphs } from "@/engine/textLayout";

/** Latin glyphs come from Inter, everything it lacks falls back to Noto Sans JP. */
const APP_FONTS = ["Inter Variable", "Noto Sans JP Variable", "sans-serif"];
/** The fonts of the app also stand in for characters and whole fonts that are missing. */
export const fontFamilies = (name: string) => (name === APP_FONT ? APP_FONTS : [name, ...APP_FONTS]);

const quote = (family: string) => (family === "sans-serif" ? family : `"${family}"`);
export const cssFontFamily = ({ fontFamily }: Pick<TextStyle, "fontFamily">) => fontFamilies(fontFamily).map(quote).join(", ");
const cssFont = (style: TextStyle, size = style.fontSize) => `${style.italic ? "italic " : ""}${style.fontWeight} ${size}px ${cssFontFamily(style)}`;

type FontText = Pick<TextNode, "text" | "style">;

/** Everything that is drawn, including the markers of a list. */
const glyphs = ({ text, style }: FontText) => (style.list === "none" ? text : `${text}•0123456789.`);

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

/** Width in the given style, without the space after the last letter. */
function measureWith(style: TextStyle): (text: string) => number {
  context ??= document.createElement("canvas").getContext("2d");
  const ctx = context;
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.font = cssFont(style);
  ctx.letterSpacing = `${style.letterSpacing}px`;
  return (s) => (s ? ctx.measureText(s).width - style.letterSpacing : 0);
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

interface Line { text: string; marker: string | null }
interface Layout { lines: Line[]; indent: number; height: number }

/** Typing into a large table lays out every cell again, and nearly all of them are as before. */
const layouts = new Map<string, Layout>();
const MAX_LAYOUTS = 6000;
// Widths change when a font arrives in place of a substitute.
if (typeof document !== "undefined") document.fonts.addEventListener("loadingdone", () => layouts.clear());
interface PlacedLine { text: string; x: number; width: number; marker: { text: string; x: number; width: number } | null }

/** `indent` is the room that a list keeps free for its markers, on the left of every line. */
export function layoutText(node: TextNode): Layout {
  const { style } = node;
  const key = [cssFont(style), style.lineHeight, style.letterSpacing, style.list, node.width, node.text].join("|");
  let layout = layouts.get(key);
  if (!layout) {
    if (layouts.size >= MAX_LAYOUTS) layouts.clear();
    layouts.set(key, (layout = layOut(node)));
  }
  return layout;
}

function layOut(node: TextNode): Layout {
  const { style } = node;
  const measure = measureWith(style);
  const paragraphs = splitParagraphs(node.text);
  const markers = listMarkers(paragraphs, style.list);
  const widest = markers.reduce((w, m) => Math.max(w, measure(m ?? "")), 0);
  const indent = widest > 0 ? widest + style.fontSize * MARKER_GAP : 0;
  const lines = paragraphs.flatMap((p, i) =>
    breakLines(p, Math.max(1, node.width - indent), measure).map((text, k) => ({ text, marker: k === 0 ? (markers[i] ?? null) : null })));
  return { lines, indent, height: lines.length * style.fontSize * style.lineHeight };
}

/** The lines as they are drawn, with their place inside of the box. */
export function measureLines(node: TextNode): PlacedLine[] {
  const { lines, indent } = layoutText(node);
  const { align, fontSize } = node.style;
  const measure = measureWith(node.style);
  return lines.map(({ text, marker }) => {
    const width = measure(text);
    const x = indent + (align === "left" ? 0 : (node.width - indent - width) * (align === "center" ? 0.5 : 1));
    const markerWidth = measure(marker ?? "");
    return { text, x, width, marker: marker === null ? null : { text: marker, width: markerWidth, x: x - fontSize * MARKER_GAP - markerWidth } };
  });
}

/** From the top of a line to its baseline, exactly where PixiJS puts it. */
function baselineOf(style: TextStyle): number {
  const { ascent, fontSize } = CanvasTextMetrics.measureFont(cssFont(style));
  return Math.max(0, (style.fontSize * style.lineHeight - fontSize) / 2) + ascent;
}

/** The lines below the text, inside of its box. */
export function underlines(node: TextNode): Rect[] {
  const { underline, fontSize, lineHeight } = node.style;
  if (!underline) return [];
  const top = baselineOf(node.style) + fontSize * UNDERLINE.offset;
  return measureLines(node).flatMap(({ x, width }, i) =>
    (width > 0 ? [{ x, y: i * fontSize * lineHeight + top, width, height: fontSize * UNDERLINE.thickness }] : []));
}

/** Draws the letters in one color, exactly where PixiJS puts them. */
export function paintLetters(ctx: CanvasRenderingContext2D, node: TextNode, lineWidth: number): void {
  const { style } = node;
  ctx.font = cssFont(style);
  ctx.letterSpacing = `${style.letterSpacing}px`;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  const baseline = baselineOf(style);
  measureLines(node).forEach(({ text, x, marker }, i) => {
    const y = i * style.fontSize * style.lineHeight + baseline;
    for (const part of marker ? [marker, { text, x }] : [{ text, x }]) {
      if (lineWidth > 0) ctx.strokeText(part.text, part.x, y);
      ctx.fillText(part.text, part.x, y);
    }
  });
  const edge = lineWidth / 2;
  for (const { x, y, width, height } of underlines(node)) ctx.fillRect(x - edge, y - edge, width + lineWidth, height + lineWidth);
}

const MAX_PARTS = 500;

/**
 * Where the lines, words or letters of a text are. They tile its picture without gaps, so
 * that they look like the text itself as long as nothing moves. Those at the edges reach
 * out by `margin`.
 */
export function textParts(node: TextNode, unit: "line" | "word" | "letter", margin: number): Rect[] {
  const height = node.style.fontSize * node.style.lineHeight;
  const measure = measureWith(node.style);
  const lines = measureLines(node);
  const parts: Rect[] = [];
  lines.forEach(({ text, x }, i) => {
    const y = i === 0 ? -margin : i * height;
    const bottom = i === lines.length - 1 ? node.height + margin : (i + 1) * height;
    const own = partsOfLine(text, unit);
    let left = -margin;
    own.forEach(({ end }, k) => {
      const right = k === own.length - 1 ? node.width + margin : x + measure(text.slice(0, end)) + node.style.letterSpacing;
      parts.push({ x: left, y, width: Math.max(0, right - left), height: bottom - y });
      left = right;
    });
  });
  // Nobody can follow that many. Larger parts look better then, and cost less.
  return parts.length <= MAX_PARTS || unit === "line" ? parts : textParts(node, unit === "letter" ? "word" : "line", margin);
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
export function paintCells(ctx: CanvasRenderingContext2D, table: TableNode, own: boolean): void {
  for (const text of placeCells(table)) {
    ctx.save();
    ctx.translate(text.x, text.y);
    if (own) ctx.fillStyle = text.style.color;
    paintLetters(ctx, text, 0);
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
  const { indent } = layoutText(node);
  return measureLines(node).flatMap(({ width, x }, i) =>
    (width > 0 ? [{ x: x - indent - p, y: i * height, width: width + indent + p * 2, height }] : []));
}
