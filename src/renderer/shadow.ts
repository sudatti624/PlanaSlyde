import { Texture } from "pixi.js";
import type { Shadow } from "@/engine/model";
import type { Painter } from "@/engine/pdfCanvas";
import type { PathTarget } from "./paint";

/** Lets the functions that draw outlines on the GPU draw on a 2D canvas as well. */
export class CanvasPath implements PathTarget {
  constructor(private readonly ctx: Painter) {}
  moveTo(x: number, y: number): this { this.ctx.moveTo(x, y); return this; }
  lineTo(x: number, y: number): this { this.ctx.lineTo(x, y); return this; }
  arc(x: number, y: number, r: number, start: number, end: number): this { this.ctx.arc(x, y, r, start, end); return this; }
  closePath(): this { this.ctx.closePath(); return this; }
  rect(x: number, y: number, w: number, h: number): this { this.ctx.rect(x, y, w, h); return this; }
  ellipse(x: number, y: number, rx: number, ry: number): this { this.ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); return this; }
  poly(points: number[]): this {
    for (let i = 0; i < points.length; i += 2) this.ctx[i === 0 ? "moveTo" : "lineTo"](points[i] ?? 0, points[i + 1] ?? 0);
    this.ctx.closePath();
    return this;
  }
}

/** How far a shadow can be seen from the edge of the object, without its offset. */
export const softEdge = (shadow: Shadow) => shadow.blur * 1.5;

const MAX_SIZE = 4096;

/**
 * Draws the shadow of a silhouette once, so that moving the object costs nothing more.
 * `bleed` is how far the silhouette reaches over the box of the object.
 */
export function shadowPicture(shadow: Shadow, width: number, height: number, bleed: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const margin = Math.ceil(bleed + softEdge(shadow)) + 2;
  const [w, h] = [width + margin * 2, height + margin * 2];
  // Soft edges need few pixels.
  const scale = Math.min(shadow.blur > 0 ? Math.min(2, 16 / shadow.blur) : 2, MAX_SIZE / Math.max(w, h));
  const canvas = () => Object.assign(document.createElement("canvas"), { width: Math.ceil(w * scale), height: Math.ceil(h * scale) });
  const [shape, result] = [canvas(), canvas()];
  const [from, to] = [shape.getContext("2d"), result.getContext("2d")];
  if (!from || !to) return null;
  from.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
  draw(from);
  // The silhouette itself stays outside of the canvas. Only its shadow falls into it.
  to.shadowColor = `${shadow.color}${Math.round(shadow.opacity * 255).toString(16).padStart(2, "0")}`;
  to.shadowBlur = shadow.blur * scale;
  to.shadowOffsetX = result.width;
  to.drawImage(shape, -result.width, 0);
  // Gives the memory back at once instead of at the next garbage collection.
  shape.width = shape.height = 0;
  return { canvas: result, x: -margin, y: -margin, width: result.width / scale, height: result.height / scale };
}

/** The same for the GPU. */
export function castShadow(...args: Parameters<typeof shadowPicture>) {
  const picture = shadowPicture(...args);
  return picture && { ...picture, texture: Texture.from(picture.canvas, true) };
}
