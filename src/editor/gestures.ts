import { copyStacks } from "@/engine/stack";
/** Pointer gestures on the canvas. Each one previews its effect and commits a single undo step. */
import { addNodes, cloneNodes, updateNodes } from "@/engine/commands";
import { createShape, createText, fitTextBox } from "@/engine/factory";
import type { Curve } from "@/engine/flowGeometry";
import { boundsOf, centerOf, rectFromPoints, rotatePoint, unionBounds, type Frame, type Point, type Rect } from "@/engine/geometry";
import { nodesInRect } from "@/engine/hitTest";
import { pickUnit } from "@/engine/groups";
import type { SceneNode, Slide, TableNode } from "@/engine/model";
import { snapRect, snapSides, type Guide } from "@/engine/snap";
import { cellAt, moveDivider, type CellAddress, type TableAxis } from "@/engine/table";
import { scaleLetters } from "@/engine/richText";
import { handleDirection, resizeFrame, rotateFrame, scaleFrameWithin, selectionFrame, type Handle } from "@/engine/transform";
import { fitText, startTextEditing } from "./actions";
import { commitPreview, discardPreview, previewChange } from "./documentStore";
import { currentSlide, editorStore, select, selectCells, selectedNodes, type Tool } from "./editorStore";
import { t } from "./settings";

export interface PointerInput { world: Point; shift: boolean; alt: boolean; ctrl: boolean }
export interface Feedback { drawing?: readonly Point[]; guides?: readonly Guide[]; marquee?: Rect | null; connection?: { curve: Curve; target: string | null } }

export interface Gesture {
  move(input: PointerInput): Feedback;
  /** `moved` is false when the pointer stayed within the drag threshold. */
  end(moved: boolean): void;
  cancel(): void;
}

const SNAP_PIXELS = 6;
const slideId = () => editorStore.getState().slideId ?? "";
const pick = (f: Frame): Frame => ({ x: f.x, y: f.y, width: f.width, height: f.height, rotation: f.rotation });
const cancel = () => discardPreview();

export function moveGesture(start: PointerInput, slide: Slide, size: { width: number; height: number }, zoom: number, onClick?: () => void): Gesture {
  const originals = selectedNodes().filter((n) => !n.locked);
  const bounds = unionBounds(originals.map(boundsOf));
  const clones = start.alt ? cloneNodes(originals, 0, slide.nodes) : null;
  const stacks = clones ? copyStacks(slide.stacks, originals, clones) : [];
  const moving = new Set(originals.map((n) => n.id));
  const targets = [
    { x: 0, y: 0, ...size },
    ...slide.nodes.filter((n) => n.visible && (clones || !moving.has(n.id))).map(boundsOf),
  ];
  return {
    move(input) {
      if (!bounds) return {};
      let dx = input.world.x - start.world.x;
      let dy = input.world.y - start.world.y;
      if (input.shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      let guides: readonly Guide[] = [];
      if (!input.ctrl) {
        const snap = snapRect({ ...bounds, x: bounds.x + dx, y: bounds.y + dy }, targets, SNAP_PIXELS / zoom);
        if (!input.shift || dx !== 0) dx += snap.dx;
        if (!input.shift || dy !== 0) dy += snap.dy;
        guides = snap.guides;
      }
      const shift = (n: SceneNode): SceneNode => ({ ...n, x: n.x + dx, y: n.y + dy });
      previewChange((doc) =>
        clones ? addNodes(doc, slide.id, clones.map(shift), stacks) : updateNodes(doc, slide.id, moving, shift),
      );
      return { guides };
    },
    end(moved) {
      if (!moved) return onClick?.();
      commitPreview(clones ? "duplicate" : "hMove");
      if (clones) select(clones.map((n) => n.id));
    },
    cancel,
  };
}

export function resizeGesture(start: PointerInput, handle: Handle, slide: Slide, size: { width: number; height: number }, zoom: number): Gesture {
  const nodes = selectedNodes().filter((n) => !n.locked);
  const box = selectionFrame(nodes);
  const ids = nodes.map((n) => n.id);
  const single = nodes.length === 1 ? nodes[0] : undefined;
  const corner = handle.length === 2;
  // Images, videos and audio buttons keep their proportions by default, everything else while Shift is held.
  const proportional = (single?.type === "image" || single?.type === "video" || single?.type === "audio") && corner;
  // Scaling rotated members on one axis only would shear them.
  const uniform = !single && nodes.some((n) => n.rotation % 90 !== 0);
  const targets = [{ x: 0, y: 0, ...size }, ...slide.nodes.filter((n) => n.visible && !ids.includes(n.id)).map(boundsOf)];
  return {
    move(input) {
      if (!box) return {};
      const delta = { x: input.world.x - start.world.x, y: input.world.y - start.world.y };
      const options = { keepAspect: uniform || input.shift !== proportional, fromCenter: input.alt };
      let next = resizeFrame(box, handle, delta, options);
      let guides: readonly Guide[] = [];
      // Sides of rotated frames have nothing to line up with.
      if (!input.ctrl && box.rotation === 0 && !options.keepAspect) {
        const snap = snapSides(next, handleDirection(handle), targets, SNAP_PIXELS / zoom);
        next = resizeFrame(box, handle, { x: delta.x + snap.dx, y: delta.y + snap.dy }, options);
        guides = snap.guides;
      }
      previewChange((doc) =>
        updateNodes(doc, slideId(), ids, (n) => {
          if (single) return fitText({ ...n, ...pick(next) });
          // The letters keep up with the objects around them. Dragging a side only gives them more room.
          const by = corner ? Math.sqrt((next.width * next.height) / (box.width * box.height)) : 1;
          const text = n.type === "text" && Number.isFinite(by) ? { ...n, style: scaleLetters(n.style, by) } : n;
          return fitText({ ...text, ...pick(scaleFrameWithin(n, box, next)) });
        }),
      );
      return { guides };
    },
    end: (moved) => moved && commitPreview("hResize"),
    cancel,
  };
}

export function rotateGesture(start: PointerInput): Gesture {
  const nodes = selectedNodes().filter((n) => !n.locked);
  const box = selectionFrame(nodes);
  const ids = nodes.map((n) => n.id);
  const pivot = box ? centerOf(box) : { x: 0, y: 0 };
  const angleAt = (p: Point) => (Math.atan2(p.y - pivot.y, p.x - pivot.x) * 180) / Math.PI;
  const from = angleAt(start.world);
  const base = nodes.length === 1 ? (nodes[0]?.rotation ?? 0) : 0;
  return {
    move(input) {
      let delta = angleAt(input.world) - from;
      const step = input.shift ? 15 : 1;
      delta = Math.round((base + delta) / step) * step - base;
      previewChange((doc) => updateNodes(doc, slideId(), ids, (n) => ({ ...n, ...pick(rotateFrame(n, delta, pivot)) })));
      return {};
    },
    end: (moved) => moved && commitPreview("hRotate"),
    cancel,
  };
}

export function marqueeGesture(start: PointerInput): Gesture {
  const units = new Map<string, readonly string[]>();
  const unitOf = (slide: Slide, n: SceneNode) => {
    let ids = units.get(n.id);
    if (!ids) for (const id of (ids = pickUnit(slide.nodes, n, []).ids)) units.set(id, ids);
    return ids;
  };
  const initial = start.shift ? editorStore.getState().selection : [];
  if (!start.shift) select([]);
  return {
    move(input) {
      const marquee = rectFromPoints(start.world, input.world);
      const slide = currentSlide();
      const hits = slide ? nodesInRect(slide, marquee).flatMap((n) => unitOf(slide, n)) : [];
      select([...new Set([...initial, ...hits])]);
      return { marquee };
    },
    end: () => undefined,
    cancel: () => select(initial),
  };
}

/** Extends the selection of cells to the pointer. */
export function cellsGesture(start: PointerInput, table: TableNode, from: CellAddress): Gesture {
  const before = editorStore.getState().cells;
  selectCells(table.id, from, cellAt(table, start.world));
  return {
    move(input) {
      selectCells(table.id, from, cellAt(table, input.world));
      return {};
    },
    end: () => undefined,
    cancel: () => editorStore.setState({ cells: before }),
  };
}

/** Drags the line between two rows or columns. */
export function dividerGesture(start: PointerInput, table: TableNode, axis: TableAxis, index: number, onClick: () => void): Gesture {
  return {
    move(input) {
      const delta = rotatePoint({ x: input.world.x - start.world.x, y: input.world.y - start.world.y }, -table.rotation);
      previewChange((doc) => updateNodes(doc, slideId(), [table.id], (n) => (n.type === "table" ? fitText(moveDivider(n, axis, index, axis === "row" ? delta.y : delta.x)) : n)));
      return {};
    },
    end: (moved) => (moved ? commitPreview("hResize") : onClick()),
    cancel,
  };
}

const DEFAULT_SHAPE = 320;

export function createGesture(pressed: PointerInput, tool: Exclude<Tool, "select" | "hand" | "pen" | "pencil">, slide: Slide, size: { width: number; height: number }, zoom: number): Gesture {
  const targets = [{ x: 0, y: 0, ...size }, ...slide.nodes.filter((n) => n.visible).map(boundsOf)];
  const snapPoint = (p: Point) => {
    const snap = snapRect({ ...p, width: 0, height: 0 }, targets, SNAP_PIXELS / zoom);
    return { point: { x: p.x + snap.dx, y: p.y + snap.dy }, guides: snap.guides };
  };
  const start = { world: pressed.ctrl ? pressed.world : snapPoint(pressed.world).point };
  const make = (rect: Rect): SceneNode => (tool === "text" ? createText(t("text"), "", { ...rect, height: 0 }) : createShape(t(tool), tool, rect));
  let rect: Rect | null = null;
  // One node for the whole gesture, so that its id stays the same between previews.
  const node = make({ x: 0, y: 0, width: 0, height: 0 });
  const place = (r: Rect): SceneNode => ({ ...node, ...r });

  return {
    move(input) {
      // Squares and fixed angles would be bent by it.
      const { point, guides } = input.ctrl || input.shift ? { point: input.world, guides: [] } : snapPoint(input.world);
      let { x, y } = point;
      if (input.shift && tool !== "text") {
        const side = Math.max(Math.abs(x - start.world.x), Math.abs(y - start.world.y));
        x = start.world.x + Math.sign(x - start.world.x || 1) * side;
        y = start.world.y + Math.sign(y - start.world.y || 1) * side;
      }
      if (tool === "line") {
        // A line is a box without height, rotated into the direction of the drag.
        const dx = x - start.world.x;
        const dy = y - start.world.y;
        const length = Math.hypot(dx, dy);
        let rotation = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (input.shift) rotation = Math.round(rotation / 45) * 45;
        const r = (rotation * Math.PI) / 180;
        const c = { x: start.world.x + (Math.cos(r) * length) / 2, y: start.world.y + (Math.sin(r) * length) / 2 };
        previewChange((doc) => addNodes(doc, slideId(), [{ ...node, x: c.x - length / 2, y: c.y, width: length, height: 0, rotation }]));
        return { guides };
      }
      rect = rectFromPoints(start.world, { x, y });
      if (tool === "text") return { marquee: rect, guides };
      const next = place(rect);
      previewChange((doc) => addNodes(doc, slideId(), [next]));
      return { guides };
    },
    end(moved) {
      editorStore.setState({ tool: "select" });
      if (tool === "text") {
        const box = moved && rect ? { x: rect.x, y: rect.y, width: Math.max(40, rect.width) } : { y: pressed.world.y, ...fitTextBox(pressed.world.x, 640, size.width) };
        startTextEditing(place({ ...box, height: 0 }), true);
        return;
      }
      if (!moved) {
        const height = tool === "line" ? 0 : DEFAULT_SHAPE;
        const at = place({ x: pressed.world.x - DEFAULT_SHAPE / 2, y: pressed.world.y - height / 2, width: DEFAULT_SHAPE, height });
        previewChange((doc) => addNodes(doc, slideId(), [at]));
      }
      commitPreview("hAdd");
      select([node.id]);
    },
    cancel,
  };
}
