import { CanvasTextMetrics } from "pixi.js";
import { APP_FONT } from "@/engine/fonts";
import type { Rect } from "@/engine/geometry";
import type { TextNode, TextStyle } from "@/engine/model";
import { breakLines } from "@/engine/textLayout";

/** Latin glyphs come from Inter, everything it lacks falls back to Noto Sans JP. */
const APP_FONTS = ["Inter Variable", "Noto Sans JP Variable", "sans-serif"];
/** The fonts of the app also stand in for characters and whole fonts that are missing. */
export const fontFamilies = (name: string) => (name === APP_FONT ? APP_FONTS : [name, ...APP_FONTS]);

const quote = (family: string) => (family === "sans-serif" ? family : `"${family}"`);
export const cssFontFamily = ({ fontFamily }: Pick<TextStyle, "fontFamily">) => fontFamilies(fontFamily).map(quote).join(", ");
const cssFont = (style: TextStyle, size = style.fontSize) => `${style.fontWeight} ${size}px ${cssFontFamily(style)}`;

type FontText = Pick<TextNode, "text" | "style">;

/** Web fonts are split by character range, so availability depends on the text. */
export const fontsReady = ({ text, style }: FontText) => document.fonts.check(cssFont(style, 16), text);

export async function loadFonts(nodes: Iterable<FontText>): Promise<void> {
  const pending = [...nodes].filter((n) => !fontsReady(n)).map((n) => document.fonts.load(cssFont(n.style, 16), n.text));
  // A font that fails to load falls back to a system font.
  await Promise.allSettled(pending);
}

let context: CanvasRenderingContext2D | null = null;

/** The lines as they are drawn, with their place inside of the box. */
export function measureLines(node: TextNode): { text: string; x: number; width: number }[] {
  const { lines } = layoutText(node);
  const { align, letterSpacing } = node.style;
  return lines.map((text) => {
    const width = text && context ? context.measureText(text).width - letterSpacing : 0;
    return { text, width, x: align === "left" ? 0 : (node.width - width) * (align === "center" ? 0.5 : 1) };
  });
}

/** Draws the letters in one color, exactly where PixiJS puts them. */
export function paintLetters(ctx: CanvasRenderingContext2D, node: TextNode, lineWidth: number): void {
  const { style } = node;
  ctx.font = cssFont(style);
  ctx.letterSpacing = `${style.letterSpacing}px`;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  const height = style.fontSize * style.lineHeight;
  const { ascent, fontSize } = CanvasTextMetrics.measureFont(ctx.font);
  measureLines(node).forEach(({ text, x }, i) => {
    const y = i * height + Math.max(0, (height - fontSize) / 2) + ascent;
    if (lineWidth > 0) ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  });
}

/** The areas behind the text, inside of its box. */
export function textBackdrop(node: TextNode): Rect[] {
  const { background, fontSize, lineHeight } = node.style;
  if (!background) return [];
  const { padding: p, fit } = background;
  if (fit === "box") return [{ x: -p, y: -p, width: node.width + p * 2, height: node.height + p * 2 }];
  const height = fontSize * lineHeight;
  return measureLines(node).flatMap(({ width, x }, i) => (width > 0 ? [{ x: x - p, y: i * height, width: width + p * 2, height }] : []));
}

export function layoutText(node: TextNode): { lines: string[]; height: number } {
  context ??= document.createElement("canvas").getContext("2d");
  const ctx = context;
  if (!ctx) throw new Error("2D canvas is not available");
  const { style } = node;
  ctx.font = cssFont(style);
  ctx.letterSpacing = `${style.letterSpacing}px`;
  const lines = breakLines(node.text, node.width, (s) => (s ? ctx.measureText(s).width - style.letterSpacing : 0));
  return { lines, height: lines.length * style.fontSize * style.lineHeight };
}
