/** Pointer gestures on the flow canvas. */
import { connectionCurve, hitTestFlow, inPort, outPort, slideAt, slideRect, type FlowHit } from "@/engine/flowGeometry";
import { moveSlides } from "@/engine/flow";
import { rectFromPoints, rectsIntersect, unionBounds, type Point } from "@/engine/geometry";
import type { PlanaDocument } from "@/engine/model";
import { snapRect, type Guide } from "@/engine/snap";
import { commitPreview, discardPreview, previewChange } from "./documentStore";
import { editorStore, selectEdge, selectSlides } from "./editorStore";
import { addSlideToFlow, connectSlides } from "./flowActions";
import type { Gesture, PointerInput } from "./gestures";

const SNAP_PIXELS = 6;
const HIT_PIXELS = 8;

export const flowHitAt = (doc: PlanaDocument, world: Point, zoom: number): FlowHit | null => hitTestFlow(doc, world, HIT_PIXELS / zoom);

export function beginFlowGesture(doc: PlanaDocument, input: PointerInput, zoom: number): Gesture | null {
  const hit = flowHitAt(doc, input.world, zoom);
  if (!hit) return marquee(doc, input);
  if (hit.kind === "port") return connection(doc, hit.slideId);
  if (hit.kind === "edge") {
    selectEdge(hit.edgeId);
    return null;
  }
  const { flowSelection } = editorStore.getState();
  let onClick: (() => void) | undefined;
  if (input.shift) {
    if (flowSelection.includes(hit.slideId)) onClick = () => selectSlides(flowSelection.filter((id) => id !== hit.slideId));
    else selectSlides([...flowSelection, hit.slideId]);
  } else if (!flowSelection.includes(hit.slideId)) selectSlides([hit.slideId]);
  else onClick = () => selectSlides([hit.slideId]);
  return move(doc, input, zoom, onClick);
}

function move(doc: PlanaDocument, start: PointerInput, zoom: number, onClick?: () => void): Gesture {
  const ids = new Set(editorStore.getState().flowSelection);
  const bounds = unionBounds([...ids].map((id) => slideRect(doc, id)));
  const targets = doc.slideOrder.filter((id) => !ids.has(id)).map((id) => slideRect(doc, id));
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
      previewChange((d) => ({ ...d, flow: moveSlides(d.flow, ids, dx, dy) }));
      return { guides };
    },
    end(moved) {
      if (moved) commitPreview("hMove");
      else onClick?.();
    },
    cancel: discardPreview,
  };
}

/** Dropping on a slide connects, dropping on the canvas adds a slide there. */
function connection(doc: PlanaDocument, from: string): Gesture {
  const start = outPort(slideRect(doc, from));
  let target: string | null = null;
  let end: Point = start;
  return {
    move(input) {
      const over = slideAt(doc, input.world);
      target = over === from ? null : over;
      end = input.world;
      return { connection: { curve: connectionCurve(start, target ? inPort(slideRect(doc, target)) : end), target } };
    },
    end(moved) {
      if (!moved) selectSlides([from]);
      else if (target) connectSlides(from, target);
      else if (slideAt(doc, end) !== from) addSlideToFlow(end, from);
    },
    cancel: () => undefined,
  };
}

function marquee(doc: PlanaDocument, start: PointerInput): Gesture {
  const initial = start.shift ? editorStore.getState().flowSelection : [];
  selectSlides(initial);
  return {
    move(input) {
      const rect = rectFromPoints(start.world, input.world);
      selectSlides([...new Set([...initial, ...doc.slideOrder.filter((id) => rectsIntersect(slideRect(doc, id), rect))])]);
      return { marquee: rect };
    },
    end: () => undefined,
    cancel: () => selectSlides(initial),
  };
}
