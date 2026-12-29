import { boundsOf, rectsIntersect, toLocal, type Point, type Rect } from "./geometry";
import type { SceneNode, Slide } from "./model";
import { isInside, localPath, nearestOn, strokeWidthOf } from "./path";

const isPickable = (n: SceneNode) => n.visible && !n.locked;

export function hitTestNode(node: SceneNode, point: Point, tolerance = 0): boolean {
  const p = toLocal(point, node);
  const x = p.x - node.x;
  const y = p.y - node.y;
  const { width: w, height: h } = node;
  if (node.type === "path" && !node.scaleStroke) {
    const local = localPath(node);
    if (node.fill && isInside(local, { x, y }, node.fillRule)) return true;
    const nearest = nearestOn(local, { x, y });
    return nearest !== null && nearest.distance <= tolerance + strokeWidthOf(node) / 2;
  }
  const t = node.type === "shape" ? tolerance + (node.stroke?.width ?? 0) / 2 : tolerance;
  if (x < -t || y < -t || x > w + t || y > h + t) return false;
  if (node.type !== "shape" || w <= 0 || h <= 0) return true;
  const u = (x / w) * 2 - 1;
  const v = (y / h) * 2 - 1;
  // Relative slack so that thin shapes stay easy to grab.
  const slack = 1 + (2 * t) / Math.min(w, h);
  switch (node.shape) {
    case "ellipse":
      return u * u + v * v <= slack * slack;
    case "diamond":
      return Math.abs(u) + Math.abs(v) <= slack;
    case "triangle":
      return Math.abs(u) <= (v + 1) / 2 + (slack - 1);
    default:
      return true;
  }
}

/** Topmost pickable node under the point. */
export function hitTest(slide: Slide, point: Point, tolerance = 0): SceneNode | null {
  for (let i = slide.nodes.length - 1; i >= 0; i--) {
    const node = slide.nodes[i];
    if (node && isPickable(node) && hitTestNode(node, point, tolerance)) return node;
  }
  return null;
}

export function nodesInRect(slide: Slide, rect: Rect): SceneNode[] {
  return slide.nodes.filter((n) => isPickable(n) && rectsIntersect(boundsOf(n), rect));
}
