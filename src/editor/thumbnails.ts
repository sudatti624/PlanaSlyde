import { composeSlide } from "@/engine/masters";
import type { PlanaDocument, Slide } from "@/engine/model";
import { isImageAsset, pictureOf } from "@/engine/media";
import { textsOf } from "@/engine/table";
import { assetBytes } from "./assets";
import type { SceneRenderer } from "@/renderer/SceneRenderer";
import { loadFonts } from "@/renderer/text";

const WIDTH = 320;
let renderer: SceneRenderer | null = null;

export const setThumbnailRenderer = (r: SceneRenderer | null) => {
  renderer = r;
};

export async function renderThumbnail(slide: Slide, doc: Pick<PlanaDocument, "slideSize" | "assets">, width = WIDTH, bare = false): Promise<HTMLCanvasElement | null> {
  const fonts = loadFonts(textsOf(slide.nodes));
  const textures = slide.nodes.map((n) => {
    const info = doc.assets[pictureOf(n) ?? ""];
    const bytes = info && assetBytes(info.id);
    return bytes && isImageAsset(info) && renderer?.loadTexture(info.id, bytes, info.mime);
  });
  await Promise.all([fonts, ...textures]);
  return renderer?.snapshot(slide, doc.slideSize, width, bare) ?? null;
}

/**
 * A picture of any slide as base64. Null when the canvas is not available.
 * canvas.toBlob waits for idle time and was seen to stall for seconds, so the
 * picture is encoded at once.
 */
export async function slideImage(slide: Slide, doc: PlanaDocument, width: number, type: "image/png" | "image/webp"): Promise<string | null> {
  const canvas = await renderThumbnail(slide, doc, width);
  return canvas?.toDataURL(type, 0.9).split(",")[1] ?? null;
}

const COVER_TIMEOUT = 2000;

/** PNG of the first slide for the home screen. Saving goes on without it when it cannot be made. */
export async function coverThumbnail(doc: PlanaDocument): Promise<Uint8Array | undefined> {
  const slide = doc.slides[doc.slideOrder[0] ?? ""];
  if (!slide) return undefined;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), COVER_TIMEOUT));
  const picture = slideImage(composeSlide(doc, slide), doc, 480, "image/png").catch((e: unknown) => {
    console.warn("The cover picture could not be made", e);
    return null;
  });
  const data = await Promise.race([picture, timeout]);
  return data ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : undefined;
}
