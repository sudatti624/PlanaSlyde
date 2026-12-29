/** Drawing and changing free outlines on the canvas. */
import { updateNodes } from "@/engine/commands";
import { createPath, solid } from "@/engine/factory";
import { rotatePoint, type Point } from "@/engine/geometry";
import type { PathNode, SceneNode, SubPath } from "@/engine/model";
import { distance, drawnPath, localPath, moveHandle, movePoint, nearestOn, removePoint, reshape, shapeToPath, splitSegment, toggleSmooth, worldPath, type PathAddress } from "@/engine/path";
import type { PathOverlay } from "@/renderer/Overlay";
import { addNodes as insertNodes, updateSelection } from "./actions";
import { applyChange, commitPreview, discardPreview, previewChange } from "./documentStore";
import { editedPath, editorStore, select, selectedNodes } from "./editorStore";
import type { Gesture, PointerInput } from "./gestures";
import { t } from "./settings";

/** Pixels on the screen. */
const REACH = 9;
const LINE = { color: "#202020", opacity: 1, width: 6 };
const slideId = () => editorStore.getState().slideId ?? "";
const mirror = (p: Point, q: Point): Point => ({ x: 2 * p.x - q.x, y: 2 * p.y - q.y });

// Pen

/** Turns the points into an object. One alone is dropped. */
export function finishPen(closed = false): boolean {
  const { pen } = editorStore.getState();
  if (!pen) return false;
  editorStore.setState({ pen: null, tool: "select" });
  if (pen.length > 1) insertNodes([createPath(t("path"), [{ closed, points: [...pen] }], { stroke: LINE, fill: closed ? solid("#DDD2FA") : null })], "hAdd");
  return true;
}

export function undoPenPoint(): boolean {
  const { pen } = editorStore.getState();
  if (!pen) return false;
  editorStore.setState({ pen: pen.length > 1 ? pen.slice(0, -1) : null });
  return true;
}

/** From the last point, in steps of 45 degrees. */
function straighten(from: Point, to: Point): Point {
  const angle = (Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * Math.PI) / 4;
  const length = Math.cos(angle) * (to.x - from.x) + Math.sin(angle) * (to.y - from.y);
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

export function penGesture(start: PointerInput, zoom: number): Gesture {
  const before = editorStore.getState().pen ?? [];
  const [first] = before;
  const last = before.at(-1);
  const closing = first !== undefined && before.length > 1 && distance(first, start.world) <= REACH / zoom;
  const at = closing ? first : start.shift && last ? straighten(last, start.world) : start.world;
  if (!closing) editorStore.setState({ pen: [...before, { ...at, in: null, out: null }] });
  return {
    move(input) {
      const out = { x: input.world.x, y: input.world.y };
      const point = { x: at.x, y: at.y, in: mirror(at, out), out: closing ? first.out : out };
      editorStore.setState({ pen: closing ? [point, ...before.slice(1)] : [...before, point] });
      return {};
    },
    end: () => void (closing && finishPen(true)),
    cancel: () => editorStore.setState({ pen: before.length > 0 ? before : null }),
  };
}

/** What the pen has drawn so far, and where the next line would go. */
export function penOverlay(pointer: Point | null): PathOverlay | null {
  const { pen } = editorStore.getState();
  if (!pen) return null;
  const last = pen.at(-1);
  const next: SubPath[] = last && pointer ? [{ closed: false, points: [last, { x: pointer.x, y: pointer.y, in: null, out: null }] }] : [];
  return { lines: [{ closed: false, points: pen }, ...next], points: pen.map((p, i) => ({ x: p.x, y: p.y, active: i === pen.length - 1 })), handles: last ? [last.in, last.out].flatMap((h) => (h ? [{ from: last, to: h }] : [])) : [] };
}

export function pencilGesture(start: PointerInput, zoom: number): Gesture {
  const raw: Point[] = [start.world];
  return {
    move(input) {
      raw.push(input.world);
      return { drawing: raw };
    },
    end(moved) {
      const path = moved ? drawnPath(raw, 2.5 / zoom) : null;
      if (path) {
        insertNodes([createPath(t("path"), [path], { stroke: LINE })], "hAdd");
        // Handwriting takes more than one line.
        editorStore.setState({ tool: "pencil" });
      }
    },
    cancel: () => undefined,
  };
}

// Points

export function startPathEditing(node: PathNode): void {
  if (node.locked) return;
  select([node.id], node.groups);
  editorStore.setState({ pathEdit: { nodeId: node.id, at: null } });
}

/** Shapes become paths first. */
export function editPoints(): void {
  const [node, ...others] = selectedNodes();
  if (!node || others.length > 0 || node.locked) return;
  if (node.type === "shape") updateSelection("hConvert", (n) => (n.type === "shape" ? shapeToPath(n) : n));
  const [path] = selectedNodes();
  if (path?.type === "path") startPathEditing(path);
}

export function endPathEditing(): boolean {
  if (!editedPath()) return false;
  editorStore.setState({ pathEdit: null });
  return true;
}

const setPoint = (nodeId: string, at: PathAddress | null) => editorStore.setState({ pathEdit: { nodeId, at } });

export function removeSelectedPoint(): boolean {
  const edited = editedPath();
  if (!edited) return false;
  const { node, at } = edited;
  const left = at && removePoint(localPath(node), at);
  if (left && left.length > 0) {
    updateSelection("hPoints", (n) => (n.type === "path" ? reshape(n, left) : n));
    setPoint(node.id, null);
  }
  return true;
}

type Target = { kind: "handle"; side: "in" | "out"; at: PathAddress } | { kind: "point"; at: PathAddress } | { kind: "line"; path: number; segment: number; t: number };

export function pathTargetAt(point: Point, zoom: number): Target | null {
  const edited = editedPath();
  if (!edited) return null;
  const paths = worldPath(edited.node);
  const reach = REACH / zoom;
  const { at } = edited;
  const active = at && paths[at.path]?.points[at.point];
  if (at && active) for (const side of ["out", "in"] as const) if (active[side] && distance(active[side], point) <= reach) return { kind: "handle", side, at };
  let best: { at: PathAddress; away: number } | null = null;
  paths.forEach((s, path) => s.points.forEach((p, i) => {
    const away = distance(p, point);
    if (away <= reach && (!best || away < best.away)) best = { at: { path, point: i }, away };
  }));
  if (best) return { kind: "point", at: (best as { at: PathAddress }).at };
  const line = nearestOn(paths, point);
  return line && line.distance <= reach ? { kind: "line", path: line.path, segment: line.segment, t: line.t } : null;
}

/** Null when the pointer is not on the path. Pressing there ends the editing. */
export function pointsGesture(start: PointerInput, zoom: number): Gesture | null {
  const edited = editedPath();
  const target = pathTargetAt(start.world, zoom);
  if (!edited || !target) return null;
  const { node } = edited;
  let local = localPath(node);
  let at: PathAddress;
  const added = target.kind === "line";
  if (added) {
    local = splitSegment(local, target.path, target.segment, target.t);
    at = { path: target.path, point: target.segment + 1 };
  } else at = target.at;
  const show = (paths: readonly SubPath[]) => previewChange((doc) => updateNodes(doc, slideId(), [node.id], (n) => (n.type === "path" ? reshape(node, paths) : n)));
  const before = edited.at;
  if (added) show(local);
  setPoint(node.id, at);
  return {
    move(input) {
      const delta = rotatePoint({ x: input.world.x - start.world.x, y: input.world.y - start.world.y }, -node.rotation);
      if (input.shift && target.kind !== "handle") {
        if (Math.abs(delta.x) > Math.abs(delta.y)) delta.y = 0;
        else delta.x = 0;
      }
      if (target.kind === "handle") {
        const from = local[at.path]?.points[at.point]?.[target.side];
        if (from) show(moveHandle(local, at, target.side, { x: from.x + delta.x, y: from.y + delta.y }, input.alt));
      } else show(movePoint(local, at, delta.x, delta.y));
      return {};
    },
    end: (moved) => {
      if (moved || added) commitPreview("hPoints");
    },
    cancel: () => {
      discardPreview();
      setPoint(node.id, before);
    },
  };
}

/** Switches between a corner and a curve. */
export function toggleSmoothAt(point: Point, zoom: number): boolean {
  const edited = editedPath();
  const target = pathTargetAt(point, zoom);
  if (!edited || target?.kind !== "point") return edited !== null;
  updateSelection("hPoints", (n) => (n.type === "path" ? reshape(n, toggleSmooth(localPath(n), target.at)) : n));
  setPoint(edited.node.id, target.at);
  return true;
}

export function pointsOverlay(): PathOverlay | null {
  const edited = editedPath();
  if (!edited) return null;
  const { node, at } = edited;
  const lines = worldPath(node);
  const active = at && lines[at.path]?.points[at.point];
  return {
    lines,
    points: lines.flatMap((s, path) => s.points.map((p, i) => ({ x: p.x, y: p.y, active: at?.path === path && at.point === i }))),
    handles: active ? [active.in, active.out].flatMap((h) => (h ? [{ from: active, to: h }] : [])) : [],
  };
}

/** Puts objects in the place of another one, as one step. */
export function replaceNode(nodeId: string, nodes: readonly SceneNode[]): void {
  applyChange("hConvert", (doc) => {
    const slide = doc.slides[slideId()];
    if (!slide) return doc;
    return { ...doc, slides: { ...doc.slides, [slide.id]: { ...slide, nodes: slide.nodes.flatMap((n) => (n.id === nodeId ? [...nodes] : [n])), animations: slide.animations.filter((a) => a.nodeId !== nodeId) } } };
  });
  select(nodes.map((n) => n.id));
}
