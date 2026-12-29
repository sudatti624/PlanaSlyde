/** Draws charts on a 2D canvas. The editor, the presentation and the export share the result. */
import { chartTexts, chartTextStyle, layoutChart, type ChartBar, type ChartLayout } from "@/engine/chart";
import type { ChartNode, TextNode } from "@/engine/model";
import type { Painter } from "@/engine/pdfCanvas";
import { paintLetters, textWidth } from "./text";

export const placeChart = (n: ChartNode): ChartLayout => layoutChart(n, textWidth(chartTextStyle(n.style)));
export const placeChartTexts = (n: ChartNode): TextNode[] => chartTexts(n, placeChart(n));

function barPath(ctx: Painter, { x, y, width, height, end, radius: r }: ChartBar): void {
  const square = !end && r > 0;
  const round = (...ends: ChartBar["end"][]) => (square || ends.includes(end) ? r : 0);
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, [round("top", "left"), round("top", "right"), round("bottom", "right"), round("bottom", "left")]);
}

/** Without `own` colors, only the shape counts, as for shadows. */
export function paintChart(ctx: Painter, n: ChartNode, own: boolean): void {
  const layout = placeChart(n);
  const ink = (color: string) => {
    if (own) ctx.fillStyle = ctx.strokeStyle = color;
  };
  const f = n.style.fontSize;
  ctx.lineJoin = ctx.lineCap = "round";
  if (own) {
    ctx.lineCap = "butt";
    for (const { x1, y1, x2, y2, strong } of layout.rules.filter((r) => !r.strong)) {
      ink(n.style.color);
      ctx.globalAlpha = strong ? 0.5 : 0.15;
      ctx.lineWidth = Math.max(1, f * 0.05);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.lineCap = "round";
  }
  const trace = (points: readonly { x: number; y: number }[]) => {
    ctx.beginPath();
    points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  };
  for (const { points, color, opacity } of layout.areas) {
    ink(color);
    ctx.globalAlpha = opacity;
    trace(points);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const bar of layout.bars) {
    ink(bar.color);
    barPath(ctx, bar);
    ctx.fill();
  }
  const slits = Math.max(2, f * 0.1);
  ctx.save();
  // Cuts between the slices let the slide shine through. Everything but the cut stays, one after the other.
  if (layout.slices.length > 1)
    for (const { x, y, radius, inner, from } of layout.slices) {
      const [cos, sin] = [Math.cos(from), Math.sin(from)];
      const [far, side] = [radius + 1, slits / 2];
      ctx.beginPath();
      ctx.rect(x - far * 2, y - far * 2, far * 4, far * 4);
      ctx.moveTo(x + cos * inner - sin * side, y + sin * inner + cos * side);
      ctx.lineTo(x + cos * far - sin * side, y + sin * far + cos * side);
      ctx.lineTo(x + cos * far + sin * side, y + sin * far - cos * side);
      ctx.lineTo(x + cos * inner + sin * side, y + sin * inner - cos * side);
      ctx.closePath();
      ctx.clip("evenodd");
    }
  for (const { x, y, radius, inner, from, to, color } of layout.slices) {
    ink(color);
    ctx.beginPath();
    ctx.arc(x, y, radius, from, to);
    if (inner > 0) ctx.arc(x, y, inner, to, from, true);
    else if (to - from < Math.PI * 2 - 1e-6) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  for (const { points, color, width } of layout.lines) {
    ink(color);
    ctx.lineWidth = width;
    trace(points);
    ctx.stroke();
  }
  for (const { x, y, radius, color } of layout.dots) {
    ink(color);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const base = layout.rules.find((r) => r.strong);
  if (own && base) {
    ink(n.style.color);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = Math.max(1, f * 0.06);
    ctx.lineCap = "butt";
    trace([{ x: base.x1, y: base.y1 }, { x: base.x2, y: base.y2 }]);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const text of chartTexts(n, layout)) {
    ctx.save();
    ctx.translate(text.x, text.y);
    ink(text.style.color);
    paintLetters(ctx, text, 0);
    ctx.restore();
  }
}
