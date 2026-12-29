import { Graphics } from "pixi.js";
import { cornersOf, type Frame, type Point, type Rect } from "@/engine/geometry";
import type { SubPath } from "@/engine/model";
import { mapPath, tracePath } from "@/engine/path";
import type { Guide } from "@/engine/snap";
import { HANDLES, handlePosition, type Handle } from "@/engine/transform";
import { toScreen, type Viewport } from "@/engine/viewport";

/** Lines, points and handles of a path, in slide coordinates. */
export interface PathOverlay {
  lines: readonly SubPath[];
  points: readonly (Point & { active: boolean })[];
  handles: readonly { from: Point; to: Point }[];
}

export interface OverlayState {
  /** Frames of the selected nodes. */
  outlines: readonly Frame[];
  /** Box with handles around the selection. */
  box: Frame | null;
  handles: readonly Handle[];
  hover: Frame | null;
  marquee: Rect | null;
  guides: readonly Guide[];
  /** Corners of the selected cells of a table. */
  cells: readonly Point[] | null;
  path: PathOverlay | null;
}

export const EMPTY_OVERLAY: OverlayState = { outlines: [], box: null, handles: HANDLES, hover: null, marquee: null, guides: [], cells: null, path: null };

export const ROTATE_HANDLE_DISTANCE = 26;
const SELECTION = 0x8068f5;
const GUIDE = 0xff5798;

/** Screen position of the rotation handle, above the top edge of the box. */
export function rotateHandlePosition(box: Frame, viewport: Viewport): Point {
  const top = toScreen(handlePosition(box, "n"), viewport);
  const angle = ((box.rotation - 90) * Math.PI) / 180;
  return { x: top.x + Math.cos(angle) * ROTATE_HANDLE_DISTANCE, y: top.y + Math.sin(angle) * ROTATE_HANDLE_DISTANCE };
}

/** Selection feedback, drawn in screen space so that it keeps its size at any zoom. */
export class Overlay {
  readonly graphics = new Graphics();

  draw(state: OverlayState, viewport: Viewport): void {
    const g = this.graphics.clear();
    const outline = (f: Frame, width: number, alpha = 1) =>
      g.poly(cornersOf(f).map((p) => toScreen(p, viewport)), true).stroke({ color: SELECTION, width, alpha });

    if (state.cells) g.poly(state.cells.map((p) => toScreen(p, viewport)), true).fill({ color: SELECTION, alpha: 0.14 }).stroke({ color: SELECTION, width: 2 });
    if (state.hover) outline(state.hover, 1.5, 0.55);
    for (const f of state.outlines) outline(f, 1, state.outlines.length > 1 ? 0.6 : 1);
    for (const guide of state.guides) {
      const vertical = guide.axis === "x";
      const a = toScreen(vertical ? { x: guide.position, y: guide.start } : { x: guide.start, y: guide.position }, viewport);
      const b = toScreen(vertical ? { x: guide.position, y: guide.end } : { x: guide.end, y: guide.position }, viewport);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: GUIDE, width: 1 });
    }
    if (state.box) {
      outline(state.box, 1.5);
      if (state.handles.length > 0) {
        const top = toScreen(handlePosition(state.box, "n"), viewport);
        const rotate = rotateHandlePosition(state.box, viewport);
        g.moveTo(top.x, top.y).lineTo(rotate.x, rotate.y).stroke({ color: SELECTION, width: 1, alpha: 0.6 });
        for (const p of [rotate, ...state.handles.map((h) => handlePosition(state.box as Frame, h)).map((p) => toScreen(p, viewport))])
          g.circle(p.x, p.y, 5.5).fill(0xffffff).stroke({ color: SELECTION, width: 1.5 });
      }
    }
    if (state.path) {
      const { lines, points, handles } = state.path;
      tracePath(g, mapPath(lines, (p) => toScreen(p, viewport)));
      g.stroke({ color: SELECTION, width: 1.5 });
      for (const { from, to } of handles) {
        const [a, b] = [toScreen(from, viewport), toScreen(to, viewport)];
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: SELECTION, width: 1 });
        g.circle(b.x, b.y, 4).fill(SELECTION);
      }
      for (const p of points) {
        const { x, y } = toScreen(p, viewport);
        g.rect(x - 4.5, y - 4.5, 9, 9).fill(p.active ? SELECTION : 0xffffff).stroke({ color: SELECTION, width: 1.5 });
      }
    }
    if (state.marquee) {
      const p = toScreen(state.marquee, viewport);
      g.rect(p.x, p.y, state.marquee.width * viewport.zoom, state.marquee.height * viewport.zoom)
        .fill({ color: SELECTION, alpha: 0.08 })
        .stroke({ color: SELECTION, width: 1 });
    }
  }
}
