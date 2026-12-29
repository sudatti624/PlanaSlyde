/**
 * Draws a slide for a PDF file. Shapes, letters, tables and charts become outlines.
 * Photos, videos, soft shadows and effects are pictures between them, in the right order.
 */
import { centerOf, toRadians } from "@/engine/geometry";
import type { SceneNode, ShapeNode, Slide, TableNode, TextNode } from "@/engine/model";
import { PdfCanvas, type PdfPicture } from "@/engine/pdfCanvas";
import { patternLayout } from "@/engine/pattern";
import { textsOf } from "@/engine/table";
import { paintChart } from "./chart";
import type { Outliner } from "./outlines";
import { canvasPaint, paintPath, shapeBox, shapePath } from "./paint";
import { CanvasPath, shadowPicture } from "./shadow";
import { bleed, paintSilhouette, shadowOffset } from "./silhouette";
import { borderAreas, cellAreas, paintCells, paintLetters, readFont, textBackdrop, underlines } from "./text";

interface Size { width: number; height: number }
/** Draws a slide as pixels, with or without its background. */
export type DrawPixels = (slide: Slide, bare: boolean) => Promise<HTMLCanvasElement>;
type Outlined = Exclude<SceneNode, { type: "image" | "video" | "audio" }>;

const JPEG_QUALITY = 0.92;

const isMixed = (n: SceneNode) => n.blend !== "normal" || (n.blur?.target === "behind" && n.blur.radius > 0);
const isOutlined = (n: SceneNode): n is Outlined => n.type !== "image" && n.type !== "video" && n.type !== "audio" && !(n.blur && n.blur.radius > 0);

export async function drawSlide(slide: Slide, size: Size, outliner: Outliner, draw: DrawPixels): Promise<PdfCanvas> {
  const nodes = slide.nodes.filter((n) => n.visible && n.opacity > 0 && (n.type !== "audio" || !n.hidden));
  await outliner.prepare(textsOf(nodes));
  const pdf = new PdfCanvas((text, font, spacing) => outliner.shape(text, readFont(font), spacing));
  // Whatever mixes with the colors below it needs all of them as pixels.
  const base = nodes.findLastIndex(isMixed) + 1;
  if (base > 0) pdf.picture(encode(await draw({ ...slide, nodes: nodes.slice(0, base) }, false)), 0, 0, size.width, size.height);
  else paintBackground(pdf, slide, size);
  let waiting: SceneNode[] = [];
  const flush = async () => {
    if (waiting.length === 0) return;
    const canvas = await draw({ ...slide, nodes: waiting }, true);
    waiting = [];
    const part = cut(canvas);
    if (!part) return;
    const scale = size.width / canvas.width;
    pdf.globalAlpha = 1;
    pdf.picture(encode(part.canvas), part.x * scale, part.y * scale, part.canvas.width * scale, part.canvas.height * scale);
  };
  for (const node of nodes.slice(base)) {
    const outlines = isOutlined(node) ? pdf.record(() => paintNode(pdf, node)) : null;
    if (outlines === null) waiting.push(node);
    else {
      await flush();
      pdf.add(outlines);
    }
  }
  await flush();
  return pdf;
}

function paintBackground(pdf: PdfCanvas, { background, pattern }: Slide, { width, height }: Size): void {
  pdf.fillStyle = canvasPaint(pdf, background, { x: 0, y: 0, width, height });
  pdf.globalAlpha = background.opacity;
  pdf.fillRect(0, 0, width, height);
  if (pattern.type === "none") return;
  const { columns, rows, thickness } = patternLayout(pattern, width, height);
  pdf.fillStyle = pdf.strokeStyle = pattern.color;
  pdf.globalAlpha = pattern.opacity;
  pdf.beginPath();
  if (pattern.type === "dots") {
    // Round ends without a line between them are dots.
    pdf.lineCap = "round";
    pdf.lineWidth = thickness;
    for (const y of rows) for (const x of columns) {
      pdf.moveTo(x, y);
      pdf.lineTo(x, y);
    }
    pdf.stroke();
  } else {
    for (const x of columns) pdf.rect(x - thickness / 2, 0, thickness, height);
    for (const y of rows) pdf.rect(0, y - thickness / 2, width, thickness);
    pdf.fill();
  }
}

function paintNode(pdf: PdfCanvas, node: Outlined): void {
  const center = centerOf(node);
  pdf.save();
  pdf.translate(center.x, center.y);
  pdf.rotate(toRadians(node.rotation));
  pdf.translate(-node.width / 2, -node.height / 2);
  if (node.shadow && node.shadow.opacity > 0) {
    const cast = shadowPicture(node.shadow, node.width, node.height, bleed(node), (ctx) => paintSilhouette(ctx, node));
    if (cast) {
      const offset = shadowOffset(node, node.shadow);
      pdf.globalAlpha = node.opacity;
      pdf.picture(encode(cast.canvas), cast.x + offset.x, cast.y + offset.y, cast.width, cast.height);
    }
  }
  // Single areas become translucent one by one, and drawings with several parts as a whole, as on screen.
  const whole = (draw: () => void) => pdf.group(node.opacity, node.width, node.height, bleed(node) + 200, () => {
    pdf.save();
    pdf.globalAlpha = 1;
    draw();
    pdf.restore();
  });
  switch (node.type) {
    case "shape": paintShape(pdf, node); break;
    case "path": whole(() => paintPath(pdf, node, true)); break;
    case "chart": whole(() => paintChart(pdf, node, true)); break;
    case "table": paintTable(pdf, node, whole); break;
    case "text": paintText(pdf, node, whole); break;
  }
  pdf.restore();
}

function paintShape(pdf: PdfCanvas, node: ShapeNode): void {
  const { width: w, height: h, fill, stroke } = node;
  const path = () => {
    pdf.beginPath();
    shapePath(new CanvasPath(pdf), node.shape, w, h, node.cornerRadii);
  };
  if (fill && node.shape !== "line") {
    path();
    pdf.fillStyle = canvasPaint(pdf, fill, shapeBox(node.shape, w, h));
    pdf.globalAlpha = fill.opacity * node.opacity;
    pdf.fill();
  }
  if (stroke && stroke.width > 0) {
    path();
    pdf.strokeStyle = stroke.color;
    pdf.globalAlpha = stroke.opacity * node.opacity;
    pdf.lineWidth = stroke.width;
    pdf.lineJoin = node.shape === "rectangle" ? "miter" : "round";
    pdf.lineCap = "round";
    pdf.stroke();
  }
}

function paintTable(pdf: PdfCanvas, node: TableNode, whole: (draw: () => void) => void): void {
  pdf.globalAlpha = node.opacity;
  for (const { x, y, width, height, color } of cellAreas(node)) {
    pdf.fillStyle = color;
    pdf.fillRect(x, y, width, height);
  }
  const borders = borderAreas(node);
  if (node.border && borders.length > 0) {
    pdf.fillStyle = node.border.color;
    pdf.globalAlpha = node.border.opacity * node.opacity;
    pdf.beginPath();
    for (const { x, y, width, height } of borders) pdf.rect(x, y, width, height);
    pdf.fill();
  }
  whole(() => paintCells(pdf, node, true));
}

function paintText(pdf: PdfCanvas, node: TextNode, whole: (draw: () => void) => void): void {
  const { background, outline } = node.style;
  if (background) {
    pdf.fillStyle = background.color;
    pdf.globalAlpha = background.opacity * node.opacity;
    for (const { x, y, width, height } of textBackdrop(node)) {
      pdf.beginPath();
      pdf.roundRect(x, y, width, height, background.radius);
      pdf.fill();
    }
  }
  const line = outline ? outline.width * 2 : 0;
  whole(() => {
    for (const { x, y, width, height, color } of underlines(node)) {
      if (outline && line > 0) {
        pdf.fillStyle = outline.color;
        pdf.fillRect(x - line / 2, y - line / 2, width + line, height + line);
      }
      pdf.fillStyle = color;
      pdf.fillRect(x, y, width, height);
    }
    if (outline) pdf.strokeStyle = outline.color;
    paintLetters(pdf, node, line, true, false);
  });
}

const newCanvas = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas is not available");
  return { canvas, context };
};

/** The part of a picture that is not empty. */
function cut(source: HTMLCanvasElement): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const { width: w, height: h } = source;
  const { context } = newCanvas(w, h);
  context.drawImage(source, 0, 0);
  const { data } = context.getImageData(0, 0, w, h);
  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0, at = 3; y < h; y++)
    for (let x = 0; x < w; x++, at += 4)
      if (data[at] !== 0) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
  if (right < 0) return null;
  const part = newCanvas(right - left + 1, bottom - top + 1);
  part.context.drawImage(source, -left, -top);
  return { canvas: part.canvas, x: left, y: top };
}

/** JPEG has no transparency, so it is stored apart from the colors. */
function encode(source: HTMLCanvasElement): PdfPicture {
  const { width, height } = source;
  const { canvas, context } = newCanvas(width, height);
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const alpha = new Uint8Array(width * height);
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < alpha.length; i++) {
    const a = data[i * 4 + 3] ?? 255;
    alpha[i] = a;
    weight += a;
    for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (data[i * 4 + k] ?? 0) * a;
  }
  const opaque = weight === alpha.length * 255;
  if (!opaque) {
    // Unseen pixels get the usual color. JPEG blurs colors a little, and black ones would show at the edges.
    const usual = sum.map((v) => v / (weight || 1));
    for (let i = 0; i < alpha.length; i++) {
      if (alpha[i] === 0) for (let k = 0; k < 3; k++) data[i * 4 + k] = usual[k] ?? 0;
      data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }
  const url = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  return { width, height, jpeg: Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0)), alpha: opaque ? null : alpha };
}
