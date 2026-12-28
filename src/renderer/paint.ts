import { FillGradient, type Graphics } from "pixi.js";
import type { CornerRadii, Paint, ShapeKind } from "@/engine/model";
import { toRadians } from "@/engine/geometry";

/** The part of the drawing commands that outlines need. */
export interface PathTarget {
  moveTo(x: number, y: number): this;
  lineTo(x: number, y: number): this;
  arc(x: number, y: number, radius: number, start: number, end: number): this;
  closePath(): this;
  rect(x: number, y: number, w: number, h: number): this;
  ellipse(x: number, y: number, rx: number, ry: number): this;
  poly(points: number[]): this;
}

/** Applies the paint and returns the gradient, which the caller must destroy. */
export function applyFill(g: Graphics, paint: Paint): FillGradient | null {
  if (paint.type === "solid") {
    g.fill({ color: paint.color, alpha: paint.opacity });
    return null;
  }
  const cos = Math.cos(toRadians(paint.angle));
  const sin = Math.sin(toRadians(paint.angle));
  // Long enough for the first and last colour to reach the corners of the box.
  const half = (Math.abs(cos) + Math.abs(sin)) / 2;
  const gradient = new FillGradient({
    type: "linear",
    start: { x: 0.5 - cos * half, y: 0.5 - sin * half },
    end: { x: 0.5 + cos * half, y: 0.5 + sin * half },
    colorStops: [...paint.stops].sort((a, b) => a.offset - b.offset),
    textureSpace: "local",
  });
  g.fill({ fill: gradient, alpha: paint.opacity });
  return gradient;
}

/** Rounded rectangle with individual radii, reduced like in CSS when they overlap. */
export function roundedRect(g: PathTarget, w: number, h: number, radii: CornerRadii): void {
  const [a, b, c, d] = radii;
  const ratio = (length: number, sum: number) => (sum > length ? length / sum : 1);
  const k = Math.min(ratio(w, a + b), ratio(h, b + c), ratio(w, c + d), ratio(h, d + a));
  const [tl, tr, br, bl] = [a * k, b * k, c * k, d * k];
  g.moveTo(tl, 0).lineTo(w - tr, 0);
  if (tr > 0) g.arc(w - tr, tr, tr, -Math.PI / 2, 0);
  g.lineTo(w, h - br);
  if (br > 0) g.arc(w - br, h - br, br, 0, Math.PI / 2);
  g.lineTo(bl, h);
  if (bl > 0) g.arc(bl, h - bl, bl, Math.PI / 2, Math.PI);
  g.lineTo(0, tl);
  if (tl > 0) g.arc(tl, tl, tl, Math.PI, Math.PI * 1.5);
  g.closePath();
}

export function shapePath(g: PathTarget, shape: ShapeKind, w: number, h: number, radii: CornerRadii): void {
  switch (shape) {
    case "rectangle":
      if (radii.every((r) => r === 0)) g.rect(0, 0, w, h);
      else roundedRect(g, w, h, radii);
      break;
    case "ellipse":
      g.ellipse(w / 2, h / 2, w / 2, h / 2);
      break;
    case "triangle":
      g.poly([w / 2, 0, w, h, 0, h]);
      break;
    case "diamond":
      g.poly([w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]);
      break;
    case "star": {
      const points: number[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 1 : 0.42;
        const t = (Math.PI * i) / 5 - Math.PI / 2;
        points.push(w / 2 + (Math.cos(t) * r * w) / 2, h / 2 + (Math.sin(t) * r * h) / 2);
      }
      g.poly(points);
      break;
    }
    case "line":
      g.moveTo(0, h / 2).lineTo(w, h / 2);
      break;
  }
}
