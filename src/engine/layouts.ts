import { contrastRatio } from "./checks";
import { createText } from "./factory";
import type { Paint, TextNode, TextStyle } from "./model";

export const SLIDE_LAYOUTS = ["blank", "cover", "content", "columns", "statement"] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number];

interface Size { width: number; height: number }
export interface LayoutTexts { title: string; subtitle: string; body: string }

const INKS = ["#202020", "#FFFFFF"] as const;

/** Black or white, whichever is easier to read on every color of the background. */
export function inkOn(background: Paint): string {
  const colors = background.type === "solid" ? [background.color] : background.stops.map((s) => s.color);
  const worst = (ink: string) => Math.min(...colors.map((c) => contrastRatio(ink, c)));
  return worst(INKS[1]) > worst(INKS[0]) ? INKS[1] : INKS[0];
}

/**
 * Text boxes for a new slide, the title first. They are ordinary objects with sample text.
 * Text boxes grow downwards, so there is room for a second line under every title.
 */
export function layoutNodes(layout: SlideLayout, { width: w, height: h }: Size, background: Paint, texts: LayoutTexts): TextNode[] {
  const unit = Math.min(w, h) / 1080;
  const margin = w * 0.075;
  const full = w - margin * 2;
  const color = inkOn(background);
  const box = (text: string, x: number, y: number, width: number, style: Partial<TextStyle> & { fontSize: number }) =>
    createText(text, text, { x, y, width, height: 0 }, { color, ...style, fontSize: Math.round(style.fontSize * unit) });
  const title = () => box(texts.title, margin, 90 * unit, full, { fontSize: 72, fontWeight: 700, lineHeight: 1.25 });
  const body = (x: number, y: number, width: number) => box(texts.body, x, y, width, { fontSize: 40, lineHeight: 1.6 });
  const top = 310 * unit;
  switch (layout) {
    case "blank":
      return [];
    case "cover":
      return [
        box(texts.title, margin, h * 0.5 - 190 * unit, full, { fontSize: 120, fontWeight: 700, lineHeight: 1.2 }),
        box(texts.subtitle, margin, h * 0.5 + 130 * unit, full, { fontSize: 44 }),
      ];
    case "content":
      return [title(), body(margin, top, full)];
    case "columns": {
      if (h > w) return [title(), body(margin, top, full), body(margin, top + (h - top) / 2, full)];
      const gap = 80 * unit;
      const width = (full - gap) / 2;
      return [title(), body(margin, top, width), body(margin + width + gap, top, width)];
    }
    case "statement":
      return [box(texts.title, margin, h * 0.5 - 125 * unit, full, { fontSize: 104, fontWeight: 700, lineHeight: 1.2, align: "center" })];
  }
}
