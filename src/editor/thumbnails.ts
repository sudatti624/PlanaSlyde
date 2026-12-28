import type { PlanaDocument, Slide, TextNode } from "@/engine/model";
import { assetBytes } from "./assets";
import type { SceneRenderer } from "@/renderer/SceneRenderer";
import { loadFonts } from "@/renderer/text";

const WIDTH = 320;
let renderer: SceneRenderer | null = null;

export const setThumbnailRenderer = (r: SceneRenderer | null) => {
  renderer = r;
};

export async function renderThumbnail(slide: Slide, doc: Pick<PlanaDocument, "slideSize" | "assets">, width = WIDTH): Promise<HTMLCanvasElement | null> {
  const fonts = loadFonts(slide.nodes.filter((n): n is TextNode => n.type === "text"));
  const textures = slide.nodes.map((n) => {
    const info = n.type === "image" ? doc.assets[n.assetId] : undefined;
    const bytes = info && assetBytes(info.id);
    return bytes && renderer?.loadTexture(info.id, bytes, info.mime);
  });
  await Promise.all([fonts, ...textures]);
  return renderer?.snapshot(slide, doc.slideSize, width) ?? null;
}

/** PNG of the first slide, stored in the project for the home screen. */
export async function coverThumbnail(doc: PlanaDocument): Promise<Uint8Array | undefined> {
  const slide = doc.slides[doc.slideOrder[0] ?? ""];
  if (!slide) return undefined;
  const canvas = await renderThumbnail(slide, doc, 480);
  const blob = await new Promise<Blob | null>((resolve) => (canvas ? canvas.toBlob(resolve, "image/png") : resolve(null)));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
}
