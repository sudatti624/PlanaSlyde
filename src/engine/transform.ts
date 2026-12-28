import { boundsOf, centerOf, normalizeDegrees, rotatePoint, toLocal, unionBounds, type Frame, type Point } from "./geometry";

export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Handle = (typeof HANDLES)[number];

export const MIN_SIZE = 1;

/** Direction of a handle from the centre, each axis in -1 | 0 | 1. */
export function handleDirection(handle: Handle): Point {
  return {
    x: handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0,
    y: handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0,
  };
}

export function handlePosition(f: Frame, handle: Handle): Point {
  const d = handleDirection(handle);
  const c = centerOf(f);
  return rotatePoint({ x: c.x + (d.x * f.width) / 2, y: c.y + (d.y * f.height) / 2 }, f.rotation, c);
}

const CORNER_REACH = 14;
const EDGE_REACH = 7;

/**
 * Handle at a point, with `zoom` screen pixels per unit. The reach is larger than
 * what is drawn, and edges can be grabbed anywhere. Inside of small frames it
 * shrinks, so that there is always room left to move them.
 */
export function handleAtPoint(f: Frame, point: Point, handles: readonly Handle[], zoom: number): Handle | null {
  const local = toLocal(point, f);
  const x = (local.x - f.x) * zoom;
  const y = (local.y - f.y) * zoom;
  const w = f.width * zoom;
  const h = f.height * zoom;
  const inside = x > 0 && y > 0 && x < w && y < h;
  const room = inside ? Math.min(w, h) / 4 : Infinity;
  const near = (handle: Handle) => {
    const d = handleDirection(handle);
    return Math.hypot(x - ((d.x + 1) / 2) * w, y - ((d.y + 1) / 2) * h);
  };
  const [nearest] = handles.filter((c) => near(c) <= Math.min(CORNER_REACH, room)).sort((a, b) => near(a) - near(b) || b.length - a.length);
  if (nearest) return nearest;
  const reach = Math.min(EDGE_REACH, room);
  return handles.find((e) => {
    if (e.length === 2) return false;
    const vertical = e === "e" || e === "w";
    const across = vertical ? Math.abs(x - (e === "e" ? w : 0)) : Math.abs(y - (e === "s" ? h : 0));
    return across <= reach && (vertical ? y >= 0 && y <= h : x >= 0 && x <= w);
  }) ?? null;
}

export interface ResizeOptions {
  keepAspect?: boolean;
  fromCenter?: boolean;
}

/**
 * Resizes a (possibly rotated) frame so that the dragged handle follows the
 * pointer while the opposite side stays in place. `delta` is in world space.
 */
export function resizeFrame(f: Frame, handle: Handle, delta: Point, options: ResizeOptions = {}): Frame {
  const dir = handleDirection(handle);
  const local = rotatePoint(delta, -f.rotation);
  const k = options.fromCenter ? 2 : 1;
  let width = dir.x === 0 ? f.width : f.width + local.x * dir.x * k;
  let height = dir.y === 0 ? f.height : f.height + local.y * dir.y * k;

  if (options.keepAspect && f.width > 0 && f.height > 0) {
    const sx = width / f.width;
    const sy = height / f.height;
    const s = dir.x === 0 ? sy : dir.y === 0 ? sx : Math.max(sx, sy);
    const scale = Math.max(s, MIN_SIZE / Math.min(f.width, f.height));
    width = f.width * scale;
    height = f.height * scale;
  }
  width = Math.max(MIN_SIZE, width);
  height = Math.max(dir.y === 0 && !options.keepAspect ? f.height : MIN_SIZE, height);
  return resizeAnchored(f, width, height, options.fromCenter ? { x: 0, y: 0 } : { x: -dir.x, y: -dir.y });
}

/** Changes the size while keeping the anchor (each axis -1 | 0 | 1) fixed in world space. */
export function resizeAnchored(f: Frame, width: number, height: number, anchor: Point): Frame {
  const c = centerOf(f);
  const shift = rotatePoint(
    { x: (anchor.x * (f.width - width)) / 2, y: (anchor.y * (f.height - height)) / 2 },
    f.rotation,
  );
  return { x: c.x + shift.x - width / 2, y: c.y + shift.y - height / 2, width, height, rotation: f.rotation };
}

export function rotateFrame(f: Frame, degrees: number, pivot: Point): Frame {
  const c = rotatePoint(centerOf(f), degrees, pivot);
  return { ...f, x: c.x - f.width / 2, y: c.y - f.height / 2, rotation: normalizeDegrees(f.rotation + degrees) };
}

/** Frame used for the selection box: the node's own frame, or the bounds of several nodes. */
export function selectionFrame(frames: readonly Frame[]): Frame | null {
  const [first] = frames;
  if (!first) return null;
  if (frames.length === 1) {
    const { x, y, width, height, rotation } = first;
    return { x, y, width, height, rotation };
  }
  const bounds = unionBounds(frames.map(boundsOf));
  return bounds && { ...bounds, rotation: 0 };
}

/** Maps a frame from one selection box to another (multi-selection resize). */
export function scaleFrameWithin(f: Frame, from: Frame, to: Frame): Frame {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const c = centerOf(f);
  const width = f.width * sx;
  const height = f.height * sy;
  return {
    x: to.x + (c.x - from.x) * sx - width / 2,
    y: to.y + (c.y - from.y) * sy - height / 2,
    width,
    height,
    rotation: f.rotation,
  };
}
