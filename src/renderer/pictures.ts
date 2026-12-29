import { svgSize } from "@/engine/svg";
import type { ImageMime } from "@/engine/model";

/** Longest side of a drawn SVG, in pixels. Sharp enough to fill a slide in full HD. */
const SVG_SIDE = 2048;
const MAX_SIDE = 32_768;

interface Vector { url: string; width: number; height: number }

/** The size has to be written into the file. Without it, browsers draw a small picture and enlarge it. */
function prepare(bytes: Uint8Array, side: number | null): Vector {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "image/svg+xml");
  const root = doc.documentElement;
  if (root.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("not an SVG");
  const natural = svgSize(root.getAttribute("width"), root.getAttribute("height"), root.getAttribute("viewBox"));
  const scale = side === null ? Math.min(1, MAX_SIDE / Math.max(natural.width, natural.height)) : side / Math.max(natural.width, natural.height);
  const width = Math.max(1, Math.round(natural.width * scale));
  const height = Math.max(1, Math.round(natural.height * scale));
  if (!root.getAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${natural.width} ${natural.height}`);
  root.setAttribute("width", `${width}`);
  root.setAttribute("height", `${height}`);
  return { url: URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: "image/svg+xml" })), width, height };
}

async function drawVector(bytes: Uint8Array): Promise<ImageBitmap> {
  const { url, width, height } = prepare(bytes, SVG_SIDE);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The pixels of a picture. */
export const decodePicture = (bytes: Uint8Array, mime: ImageMime): Promise<ImageBitmap> =>
  mime === "image/svg+xml" ? drawVector(bytes) : createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));

/** The size a picture has by itself. Fails when it cannot be shown. */
export async function pictureSize(bytes: Uint8Array, mime: ImageMime): Promise<{ width: number; height: number }> {
  const bitmap = await decodePicture(bytes, mime);
  const { width, height } = bitmap;
  bitmap.close();
  if (mime !== "image/svg+xml") return { width, height };
  const natural = prepare(bytes, null);
  URL.revokeObjectURL(natural.url);
  return { width: natural.width, height: natural.height };
}
