/** Which part of a picture is shown, and where. Crops are parts of the picture, from 0 to 1. */
import { centerOf, rotatePoint, type Rect } from "./geometry";
import type { ImageNode, VideoNode } from "./model";

export type PictureNode = ImageNode | VideoNode;
export type Crop = NonNullable<PictureNode["crop"]>;
interface Size { width: number; height: number }

export const FULL_CROP: Crop = { x: 0, y: 0, width: 1, height: 1 };
/** Smallest side of a crop. */
export const MIN_CROP = 0.02;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** source: in pixels of the picture. target: in the coordinates of the object. */
export function placePicture(picture: Size, node: Pick<PictureNode, "width" | "height" | "fit" | "crop">): { source: Rect; target: Rect } {
  const { width: w, height: h } = node;
  const crop = node.crop ?? FULL_CROP;
  const part = { x: crop.x * picture.width, y: crop.y * picture.height, width: crop.width * picture.width, height: crop.height * picture.height };
  if (node.fit === "fill" || w <= 0 || h <= 0) return { source: part, target: { x: 0, y: 0, width: w, height: h } };
  if (node.fit === "contain") {
    const scale = Math.min(w / part.width, h / part.height);
    const [width, height] = [part.width * scale, part.height * scale];
    return { source: part, target: { x: (w - width) / 2, y: (h - height) / 2, width, height } };
  }
  const scale = Math.max(w / part.width, h / part.height);
  const [width, height] = [Math.min(part.width, w / scale), Math.min(part.height, h / scale)];
  return { source: { x: part.x + (part.width - width) / 2, y: part.y + (part.height - height) / 2, width, height }, target: { x: 0, y: 0, width: w, height: h } };
}

/** The part of the picture that can be seen now. */
export function visibleCrop(picture: Size, node: PictureNode): Crop {
  const { source } = placePicture(picture, node);
  return { x: source.x / picture.width, y: source.y / picture.height, width: source.width / picture.width, height: source.height / picture.height };
}

const isFull = (c: Crop) => c.x < 1e-4 && c.y < 1e-4 && c.width > 1 - 1e-4 && c.height > 1 - 1e-4;

/** Shows another part. What stays visible does not move, so the frame follows the crop. */
export function cropNode<T extends PictureNode>(node: T, picture: Size, crop: Crop): T {
  const { source, target } = placePicture(picture, node);
  if (source.width <= 0 || source.height <= 0) return node;
  const [sx, sy] = [target.width / source.width, target.height / source.height];
  const area = {
    x: node.x + target.x + (crop.x * picture.width - source.x) * sx,
    y: node.y + target.y + (crop.y * picture.height - source.y) * sy,
    width: crop.width * picture.width * sx,
    height: crop.height * picture.height * sy,
  };
  const middle = rotatePoint(centerOf(area), node.rotation, centerOf(node));
  return { ...node, ...area, x: middle.x - area.width / 2, y: middle.y - area.height / 2, fit: node.fit === "fill" ? "fill" : "cover", crop: isFull(crop) ? null : crop };
}

/** Which sides move with the pointer. All zero: the whole crop. */
export interface CropHandle { x: -1 | 0 | 1; y: -1 | 0 | 1 }

/** `ratio` is width / height in parts of the picture. The opposite side stays in place. */
export function dragCrop(c: Crop, handle: CropHandle, dx: number, dy: number, ratio: number | null): Crop {
  if (handle.x === 0 && handle.y === 0) return { ...c, x: clamp(c.x + dx, 0, 1 - c.width), y: clamp(c.y + dy, 0, 1 - c.height) };
  const room = (start: number, length: number, side: number) => (side > 0 ? 1 - start : side < 0 ? start + length : 2 * Math.min(start + length / 2, 1 - start - length / 2));
  const [roomX, roomY] = [room(c.x, c.width, handle.x), room(c.y, c.height, handle.y)];
  let width = handle.x === 0 ? c.width : clamp(c.width + dx * handle.x, MIN_CROP, roomX);
  let height = handle.y === 0 ? c.height : clamp(c.height + dy * handle.y, MIN_CROP, roomY);
  if (ratio !== null) {
    if (handle.x === 0) width = height * ratio;
    else height = width / ratio;
    const grow = Math.max(1, MIN_CROP / width, MIN_CROP / height);
    const scale = Math.min(grow, roomX / width, roomY / height);
    width *= scale;
    height *= scale;
  }
  const place = (start: number, length: number, next: number, side: number) => clamp(side > 0 ? start : side < 0 ? start + length - next : start + (length - next) / 2, 0, 1 - next);
  return { x: place(c.x, c.width, width, handle.x), y: place(c.y, c.height, height, handle.y), width, height };
}

/** The largest crop of this shape around the middle of the current one. */
export function shapeCrop(c: Crop, ratio: number): Crop {
  const width = Math.min(1, ratio, Math.max(c.width, c.height * ratio));
  const height = width / ratio;
  return { x: clamp(c.x + (c.width - width) / 2, 0, 1 - width), y: clamp(c.y + (c.height - height) / 2, 0, 1 - height), width, height };
}
