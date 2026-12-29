import { composeDocument } from "@/engine/masters";
/** Turns slides into PDF, PNG and PowerPoint files. */
import type { PlanaDocument, Slide, TextNode } from "@/engine/model";
import { centerOf, rotatePoint, type Frame } from "@/engine/geometry";
import type { WriteLoss } from "@/engine/pptx/write";
import { PdfWriter, type TextRun } from "@/engine/pdf";
import { textsOf } from "@/engine/table";
import { platform } from "@/platform";
import { placeChartTexts } from "@/renderer/chart";
import { loadFonts, measureLines, placeCells } from "@/renderer/text";
import { currentDocument, documentStore } from "./documentStore";
import { editorStore } from "./editorStore";
import { exportPresentation } from "./pptx";
import { renderThumbnail } from "./thumbnails";
import { planVideo, renderVideo, type VideoOptions } from "./video";

export interface ExportOptions { format: "pdf" | "png" | "pptx" | "video"; slides: "all" | "current"; detail: "standard" | "high"; video: VideoOptions }

/** Pixels on the longer side. */
export const EXPORT_PIXELS = { standard: 1920, high: 3840 } as const;
/** Where the baseline lies below the middle of a line, in font sizes. */
const BASELINE = 0.35;

export class CanvasMissingError extends Error {
  override name = "CanvasMissingError";
}

const decode = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));

function textRuns(slide: Slide): TextRun[] {
  return slide.nodes.filter((n) => n.visible).flatMap((n) => {
    if (n.type === "text") return runsOf(n, 0, 0, n);
    if (n.type === "chart") return placeChartTexts(n).flatMap((text) => runsOf(text, n.x, n.y, n));
    return n.type === "table" ? placeCells(n).flatMap((cell) => runsOf(cell, n.x, n.y, n)) : [];
  });
}

/** `dx` and `dy` lead from the coordinates of the text to the slide. It turns with `frame`. */
function runsOf(n: TextNode, dx: number, dy: number, frame: Frame): TextRun[] {
  const { fontSize, lineHeight } = n.style;
  return measureLines(n).flatMap(({ marker, ...line }, i) =>
    (marker ? [marker, line] : [line]).map(({ text, x, width }) => {
      const start = rotatePoint({ x: dx + n.x + x, y: dy + n.y + (i + 0.5) * fontSize * lineHeight + BASELINE * fontSize }, frame.rotation, centerOf(frame));
      return { text, ...start, width, size: fontSize, angle: frame.rotation };
    }));
}

async function picture(slide: Slide, doc: PlanaDocument, detail: ExportOptions["detail"], bare = false): Promise<HTMLCanvasElement> {
  const { width, height } = doc.slideSize;
  const canvas = await renderThumbnail(slide, doc, Math.round((EXPORT_PIXELS[detail] * width) / Math.max(width, height)), bare);
  if (!canvas) throw new CanvasMissingError();
  return canvas;
}

/** Reading fonts takes a lot of code, which is loaded only here. */
async function startPdf(doc: PlanaDocument, detail: ExportOptions["detail"]) {
  const [{ Outliner }, { drawSlide }] = await Promise.all([import("@/renderer/outlines"), import("@/renderer/pdfSlide")]);
  const writer = new PdfWriter(doc.title);
  const outliner = new Outliner(platform.fontFile);
  const page = async (slide: Slide) => {
    // Widths are right only once the fonts are there.
    await loadFonts(textsOf(slide.nodes));
    const drawing = await drawSlide(slide, doc.slideSize, outliner, (part, bare) => picture(part, doc, detail, bare));
    return writer.page({ ...doc.slideSize, drawing, text: textRuns(slide) });
  };
  return { writer, page };
}

export interface Exported { path: string; /** What another program will not get. */ losses: ReadonlyMap<WriteLoss | "file", number> }

/** Resolves with the place of the result, or null when the user has cancelled. */
export async function exportSlides(options: ExportOptions, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<Exported | null> {
  const raw = currentDocument(documentStore.getState());
  if (!raw) return null;
  const doc = composeDocument(raw);
  const { slideId } = editorStore.getState();
  const ids = options.slides === "all" ? doc.slideOrder : [slideId ?? ""];
  const slides = ids.flatMap((id) => doc.slides[id] ?? []);
  const name = options.slides === "all" ? doc.title : `${doc.title} ${doc.slideOrder.indexOf(ids[0] ?? "") + 1}`;
  const target = await platform.exports.pick(options.format === "video" ? options.video.format : options.format !== "png" ? options.format : slides.length > 1 ? "pngs" : "png", name);
  if (target === null) return null;
  let complete = false;
  let losses: Exported["losses"] = new Map();
  try {
    onProgress(0, slides.length);
    if (options.format === "video") {
      const film = planVideo(doc, options.slides === "all" ? null : (slideId ?? ""), options.video.pause);
      const missing = await renderVideo(film, options.video, platform.exports.writeAt, (part) => onProgress(Math.round(part * 100), 100), signal);
      if (missing === null) return null;
      if (missing > 0) losses = new Map([["file", missing]]);
    }
    if (options.format === "pptx") {
      const out = await exportPresentation(doc, slides, (done) => onProgress(done, slides.length), signal);
      if (!out) return null;
      await platform.exports.writePresentation(out.files, out.media);
      ({ losses } = out);
    }
    const pdf = options.format === "pdf" ? await startPdf(doc, options.detail) : null;
    if (pdf) await platform.exports.write(pdf.writer.begin());
    if (options.format === "pdf" || options.format === "png") for (const [i, slide] of slides.entries()) {
      if (signal.aborted) return null;
      await platform.exports.write(pdf ? await pdf.page(slide) : decode((await picture(slide, doc, options.detail)).toDataURL("image/png")));
      onProgress(i + 1, slides.length);
      // Lets the progress appear and the cancel button react.
      await new Promise((done) => setTimeout(done));
    }
    if (signal.aborted) return null;
    if (pdf) await platform.exports.write(pdf.writer.end());
    complete = true;
  } finally {
    // Nothing half finished stays behind.
    if (!complete) await platform.exports.finish(false).catch(console.warn);
  }
  await platform.exports.finish(true);
  return { path: target, losses };
}
