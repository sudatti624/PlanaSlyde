/** Loads what PowerPoint files need besides their XML, and prepares what goes into them. */
import { createText } from "@/engine/factory";
import { decodePicture } from "@/renderer/pictures";
import { isImageAsset } from "@/engine/media";
import type { AssetInfo, ImageAsset, PlanaDocument, Slide } from "@/engine/model";
import { mediaPartsOf, readPptx, type PptxInput, type PptxResult } from "@/engine/pptx/read";
import { writePptx, type PptxOutput, type PptxPicture } from "@/engine/pptx/write";
import { textsOf } from "@/engine/table";
import type { Presentation } from "@/platform";
import { layoutText, loadFonts, measureLines } from "@/renderer/text";
import { assetBytes, importFile, importImage } from "./assets";
import { editorStore } from "./editorStore";
import { t } from "./settings";
import { renderThumbnail } from "./thumbnails";

const measure: PptxInput["measure"] = ({ text, style, width }) => {
  const node = { ...createText("", text, { x: 0, y: 0, width, height: 0 }), style };
  return { width: measureLines(node).reduce((most, l) => Math.max(most, l.x + l.width), 0), height: layoutText(node).height };
};

export async function importPresentation({ files, media }: Presentation, title: string): Promise<PptxResult> {
  const assets = new Map<string, { info: AssetInfo; poster: ImageAsset | null }>();
  try {
    for (const path of mediaPartsOf(files)) {
      const name = path.slice(path.lastIndexOf("/") + 1);
      const source = media.get(path);
      try {
        if (source) {
          const { info, poster = null } = await importFile(source, (part) => editorStore.setState({ importing: { name, part } }));
          assets.set(path, { info, poster });
        } else assets.set(path, { info: await importImage(new File([new Uint8Array(files.get(path) ?? [])], name)), poster: null });
      } catch (e) {
        // Formats that cannot be shown here. The reader counts the objects that need them.
        console.warn(`${path} was left out`, e);
      }
    }
  } finally {
    editorStore.setState({ importing: null });
  }
  const read = () => readPptx({ files, title, assets, measure, slideName: (n) => `${t("slide")} ${n}` });
  // Texts can only be measured when their fonts are there, and only reading tells which.
  await loadFonts(Object.values(read().doc.slides).flatMap((s) => textsOf(s.nodes)));
  return read();
}

const decode = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const asPicture = (canvas: HTMLCanvasElement): PptxPicture => ({ bytes: decode(canvas.toDataURL("image/png")), mime: "image/png", width: canvas.width, height: canvas.height });

/** Office does not show WebP. */
async function converted(info: ImageAsset, bytes: Uint8Array): Promise<PptxPicture> {
  if (info.mime !== "image/webp" && info.mime !== "image/svg+xml") return { bytes, mime: info.mime, width: info.width, height: info.height };
  const bitmap = await decodePicture(bytes, info.mime);
  const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return asPicture(canvas);
}

export async function exportPresentation(doc: PlanaDocument, slides: Slide[], onProgress: (done: number) => void, signal: AbortSignal): Promise<PptxOutput | null> {
  const pictures = new Map<string, PptxPicture>();
  const backgrounds = new Map<string, PptxPicture>();
  const wanted = new Set(slides.flatMap((s) => s.nodes.flatMap((n) => (n.type === "image" ? n.assetId : n.type === "video" ? (n.posterId ?? []) : []))));
  for (const [i, slide] of slides.entries()) {
    if (signal.aborted) return null;
    if (slide.pattern.type !== "none") {
      const canvas = await renderThumbnail({ ...slide, nodes: [], animations: [] }, doc, 1920);
      if (canvas) backgrounds.set(slide.id, asPicture(canvas));
    }
    for (const n of slide.nodes) {
      const id = n.type === "image" ? n.assetId : n.type === "video" ? n.posterId : null;
      const info = id === null ? undefined : doc.assets[id];
      const bytes = info && assetBytes(info.id);
      if (info && bytes && isImageAsset(info) && wanted.delete(info.id)) pictures.set(info.id, await converted(info, bytes));
    }
    onProgress(i + 1);
    await new Promise((done) => setTimeout(done));
  }
  return signal.aborted ? null : writePptx({ doc: { ...doc, slideOrder: slides.map((s) => s.id) }, pictures, backgrounds });
}
