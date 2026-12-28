export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }
export interface Frame extends Rect { rotation: number }

export const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
export const toDegrees = (radians: number) => (radians * 180) / Math.PI;
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Normalises to (-180, 180]. */
export function normalizeDegrees(degrees: number): number {
  const d = ((degrees % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

export function rotatePoint(p: Point, degrees: number, center: Point = { x: 0, y: 0 }): Point {
  const r = toRadians(degrees);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

export const centerOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** Corners in the order top-left, top-right, bottom-right, bottom-left. */
export function cornersOf(f: Frame): [Point, Point, Point, Point] {
  const c = centerOf(f);
  const at = (x: number, y: number) => rotatePoint({ x, y }, f.rotation, c);
  return [
    at(f.x, f.y),
    at(f.x + f.width, f.y),
    at(f.x + f.width, f.y + f.height),
    at(f.x, f.y + f.height),
  ];
}

export function boundsOf(f: Frame): Rect {
  if (f.rotation === 0) return { x: f.x, y: f.y, width: f.width, height: f.height };
  const corners = cornersOf(f);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function unionBounds(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export const rectsIntersect = (a: Rect, b: Rect) =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/** Expresses a world point in the unrotated space of the frame. */
export const toLocal = (p: Point, f: Frame): Point => rotatePoint(p, -f.rotation, centerOf(f));
