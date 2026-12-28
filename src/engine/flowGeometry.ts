/** Geometry of the flow canvas: slides, ports and connections. */
import { rectsIntersect, type Point, type Rect } from "./geometry";
import type { FlowEdge, PlanaDocument } from "./model";

export type Curve = readonly [Point, Point, Point, Point];

export function slideRect(doc: PlanaDocument, id: string): Rect {
  const p = doc.flow.positions[id] ?? { x: 0, y: 0 };
  return { x: p.x, y: p.y, ...doc.slideSize };
}

export const outPort = (r: Rect): Point => ({ x: r.x + r.width, y: r.y + r.height / 2 });
export const inPort = (r: Rect): Point => ({ x: r.x, y: r.y + r.height / 2 });

/** Leaves to the right and arrives from the left, with room to turn when going back. */
export function connectionCurve(a: Point, b: Point): Curve {
  const reach = Math.max(120, Math.abs(b.x - a.x) * 0.5, Math.abs(b.y - a.y) * 0.25);
  return [a, { x: a.x + reach, y: a.y }, { x: b.x - reach, y: b.y }, b];
}

export const edgeCurve = (doc: PlanaDocument, e: FlowEdge): Curve =>
  connectionCurve(outPort(slideRect(doc, e.from)), inPort(slideRect(doc, e.to)));

export function curvePoint([a, b, c, d]: Curve, t: number): Point {
  const s = 1 - t;
  const [p, q, r, u] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return { x: p * a.x + q * b.x + r * c.x + u * d.x, y: p * a.y + q * b.y + r * c.y + u * d.y };
}

export function distanceToCurve(curve: Curve, p: Point): number {
  let best = Infinity;
  let a = curve[0];
  for (let i = 1; i <= 32; i++) {
    const b = curvePoint(curve, i / 32);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const k = length > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy));
    a = b;
  }
  return best;
}

export type FlowHit = { kind: "port"; slideId: string } | { kind: "slide"; slideId: string } | { kind: "edge"; edgeId: string };

/** `tolerance` is in flow units. Later slides in the list lie on top. */
export function hitTestFlow(doc: PlanaDocument, p: Point, tolerance: number): FlowHit | null {
  const order = doc.slideOrder.toReversed();
  for (const slideId of order) {
    const port = outPort(slideRect(doc, slideId));
    if (Math.hypot(p.x - port.x, p.y - port.y) <= tolerance * 1.5) return { kind: "port", slideId };
  }
  const slideId = slideAt(doc, p);
  if (slideId) return { kind: "slide", slideId };
  let edgeId: string | null = null;
  let best = tolerance;
  for (const e of doc.flow.edges) {
    const d = distanceToCurve(edgeCurve(doc, e), p);
    if (d <= best) [best, edgeId] = [d, e.id];
  }
  return edgeId ? { kind: "edge", edgeId } : null;
}

export function slideAt(doc: PlanaDocument, p: Point): string | null {
  return doc.slideOrder.findLast((id) => rectsIntersect(slideRect(doc, id), { ...p, width: 0, height: 0 })) ?? null;
}

export const flowBounds = (doc: PlanaDocument): Rect[] => doc.slideOrder.map((id) => slideRect(doc, id));
