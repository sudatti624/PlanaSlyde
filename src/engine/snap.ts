import type { Rect } from "./geometry";

export interface Guide {
  axis: "x" | "y";
  /** Coordinate on `axis`. */
  position: number;
  /** Extent on the other axis. */
  start: number;
  end: number;
}

export interface SnapResult { dx: number; dy: number; guides: Guide[] }

const lines = (start: number, length: number) => [start, start + length / 2, start + length];

function snapAxis(moving: Rect, targets: readonly Rect[], threshold: number, axis: "x" | "y", linesOf = lines) {
  const horizontal = axis === "x";
  const startOf = (r: Rect) => (horizontal ? r.x : r.y);
  const lengthOf = (r: Rect) => (horizontal ? r.width : r.height);
  const crossStart = (r: Rect) => (horizontal ? r.y : r.x);
  const crossEnd = (r: Rect) => (horizontal ? r.y + r.height : r.x + r.width);
  const own = linesOf(startOf(moving), lengthOf(moving));

  let best = Infinity;
  for (const target of targets)
    for (const t of lines(startOf(target), lengthOf(target)))
      for (const o of own) if (Math.abs(t - o) < Math.abs(best)) best = t - o;
  if (Math.abs(best) > threshold) return { delta: 0, guides: [] as Guide[] };

  const guides = new Map<number, Guide>();
  for (const target of targets)
    for (const t of lines(startOf(target), lengthOf(target)))
      if (own.some((o) => Math.abs(o + best - t) < 0.01)) {
        const key = Math.round(t * 100);
        const g = guides.get(key);
        const start = Math.min(crossStart(target), crossStart(moving), g?.start ?? Infinity);
        const end = Math.max(crossEnd(target), crossEnd(moving), g?.end ?? -Infinity);
        guides.set(key, { axis, position: t, start, end });
      }
  return { delta: best, guides: [...guides.values()] };
}

/** Aligns edges and centres of `moving` with those of the targets, per axis. */
export function snapRect(moving: Rect, targets: readonly Rect[], threshold: number): SnapResult {
  const x = snapAxis(moving, targets, threshold, "x");
  const y = snapAxis(moving, targets, threshold, "y");
  return { dx: x.delta, dy: y.delta, guides: [...x.guides, ...y.guides] };
}

/** Aligns only the sides that are being dragged. The direction is -1, 0 or 1 per axis. */
export function snapSides(moving: Rect, direction: { x: number; y: number }, targets: readonly Rect[], threshold: number): SnapResult {
  const side = (d: number) => (start: number, length: number) => [d < 0 ? start : start + length];
  const none = { delta: 0, guides: [] as Guide[] };
  const x = direction.x === 0 ? none : snapAxis(moving, targets, threshold, "x", side(direction.x));
  const y = direction.y === 0 ? none : snapAxis(moving, targets, threshold, "y", side(direction.y));
  return { dx: x.delta, dy: y.delta, guides: [...x.guides, ...y.guides] };
}
