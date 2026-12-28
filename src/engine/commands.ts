/** Pure document operations. They return the same reference when nothing changes. */
import { connect, defaultRoute, insertAfter, moveInFlow, removeFromFlow } from "./flow";
import { boundsOf, unionBounds, type Rect } from "./geometry";
import { createId } from "./id";
import type { AssetInfo, PlanaDocument, SceneNode, Slide } from "./model";

export function updateSlide(doc: PlanaDocument, slideId: string, change: (slide: Slide) => Slide): PlanaDocument {
  const slide = doc.slides[slideId];
  if (!slide) return doc;
  const next = change(slide);
  return next === slide ? doc : { ...doc, slides: { ...doc.slides, [slideId]: next } };
}

export const addNodes = (doc: PlanaDocument, slideId: string, nodes: readonly SceneNode[]) =>
  nodes.length === 0 ? doc : updateSlide(doc, slideId, (s) => ({ ...s, nodes: [...s.nodes, ...nodes] }));

export function updateNodes(doc: PlanaDocument, slideId: string, ids: Iterable<string>, change: (node: SceneNode) => SceneNode): PlanaDocument {
  const targets = new Set(ids);
  return updateSlide(doc, slideId, (s) => {
    let changed = false;
    const nodes = s.nodes.map((n) => {
      if (!targets.has(n.id)) return n;
      const next = change(n);
      if (next !== n) changed = true;
      return next;
    });
    return changed ? { ...s, nodes } : s;
  });
}

export function removeNodes(doc: PlanaDocument, slideId: string, ids: Iterable<string>): PlanaDocument {
  const targets = new Set(ids);
  return updateSlide(doc, slideId, (s) => {
    const nodes = s.nodes.filter((n) => !targets.has(n.id));
    return nodes.length === s.nodes.length ? s : { ...s, nodes, animations: s.animations.filter((a) => !targets.has(a.nodeId)) };
  });
}

export const cloneNodes = (nodes: readonly SceneNode[], offset = 0): SceneNode[] =>
  nodes.map((n) => ({ ...n, id: createId(), x: n.x + offset, y: n.y + offset }));

export type StackMove = "front" | "forward" | "backward" | "back";

export function restack(doc: PlanaDocument, slideId: string, ids: Iterable<string>, move: StackMove): PlanaDocument {
  const targets = new Set(ids);
  return updateSlide(doc, slideId, (s) => {
    const picked = (n: SceneNode | undefined) => n !== undefined && targets.has(n.id);
    let nodes = [...s.nodes];
    if (move === "front" || move === "back") {
      const moved = nodes.filter(picked);
      const rest = nodes.filter((n) => !picked(n));
      nodes = move === "front" ? [...rest, ...moved] : [...moved, ...rest];
    } else {
      const step = move === "forward" ? 1 : -1;
      // Walk from the side we move towards so that a block keeps its order.
      for (let k = 0; k < nodes.length; k++) {
        const i = step === 1 ? nodes.length - 1 - k : k;
        const a = nodes[i];
        const b = nodes[i + step];
        if (a && b && picked(a) && !picked(b)) {
          nodes[i] = b;
          nodes[i + step] = a;
        }
      }
    }
    return nodes.every((n, i) => n === s.nodes[i]) ? s : { ...s, nodes };
  });
}

/** Moves a node to an index in the painting order. */
export const moveNode = (doc: PlanaDocument, slideId: string, nodeId: string, toIndex: number): PlanaDocument =>
  updateSlide(doc, slideId, (s) => {
    const from = s.nodes.findIndex((n) => n.id === nodeId);
    const node = s.nodes[from];
    const to = Math.min(s.nodes.length - 1, Math.max(0, toIndex));
    return !node || from === to ? s : { ...s, nodes: s.nodes.toSpliced(from, 1).toSpliced(to, 0, node) };
  });

export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Aligns to the slide for a single node, otherwise to the bounds of the selection. */
export function alignNodes(doc: PlanaDocument, slideId: string, ids: readonly string[], alignment: Alignment): PlanaDocument {
  const nodes = doc.slides[slideId]?.nodes.filter((n) => ids.includes(n.id)) ?? [];
  const area: Rect | null = nodes.length === 1 ? { x: 0, y: 0, ...doc.slideSize } : unionBounds(nodes.map(boundsOf));
  if (!area) return doc;
  return updateNodes(doc, slideId, ids, (n) => {
    const b = boundsOf(n);
    let { x, y } = n;
    if (alignment === "left") x += area.x - b.x;
    if (alignment === "center") x += area.x + area.width / 2 - (b.x + b.width / 2);
    if (alignment === "right") x += area.x + area.width - (b.x + b.width);
    if (alignment === "top") y += area.y - b.y;
    if (alignment === "middle") y += area.y + area.height / 2 - (b.y + b.height / 2);
    if (alignment === "bottom") y += area.y + area.height - (b.y + b.height);
    return x === n.x && y === n.y ? n : { ...n, x, y };
  });
}

/** Equalises the gaps between nodes. The outermost nodes stay in place. */
export function distributeNodes(doc: PlanaDocument, slideId: string, ids: readonly string[], axis: "x" | "y"): PlanaDocument {
  const items = (doc.slides[slideId]?.nodes ?? [])
    .filter((n) => ids.includes(n.id))
    .map((n) => {
      const b = boundsOf(n);
      return axis === "x" ? { id: n.id, start: b.x, length: b.width } : { id: n.id, start: b.y, length: b.height };
    })
    .sort((a, b) => a.start - b.start);
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last || items.length < 3) return doc;
  const total = items.reduce((sum, i) => sum + i.length, 0);
  const gap = (last.start + last.length - first.start - total) / (items.length - 1);
  const shift = new Map<string, number>();
  let cursor = first.start;
  for (const item of items) {
    shift.set(item.id, cursor - item.start);
    cursor += item.length + gap;
  }
  return updateNodes(doc, slideId, ids, (n) => {
    const d = shift.get(n.id) ?? 0;
    if (Math.abs(d) < 1e-9) return n;
    return axis === "x" ? { ...n, x: n.x + d } : { ...n, y: n.y + d };
  });
}

/** Inserts a slide after another one, in the list and in the playback flow. */
export function insertSlide(doc: PlanaDocument, slide: Slide, afterId: string | null): PlanaDocument {
  const index = afterId === null ? -1 : doc.slideOrder.indexOf(afterId);
  const slideOrder = doc.slideOrder.toSpliced(index + 1, 0, slide.id);
  return {
    ...doc,
    slideOrder,
    slides: { ...doc.slides, [slide.id]: slide },
    flow: insertAfter(doc.flow, slide.id, afterId, doc.slideSize.width),
  };
}

export function cloneSlide(slide: Slide, name: string): Slide {
  const nodes = cloneNodes(slide.nodes);
  const ids = new Map(slide.nodes.map((n, i) => [n.id, nodes[i]?.id ?? n.id]));
  const animations = slide.animations.map((a) => ({ ...a, id: createId(), nodeId: ids.get(a.nodeId) ?? a.nodeId }));
  return { ...slide, id: createId(), name, nodes, animations };
}

/** The last remaining slide cannot be removed. */
export function removeSlide(doc: PlanaDocument, slideId: string): PlanaDocument {
  if (!doc.slides[slideId] || doc.slideOrder.length <= 1) return doc;
  const { [slideId]: _removed, ...slides } = doc.slides;
  return { ...doc, slides, slideOrder: doc.slideOrder.filter((s) => s !== slideId), flow: removeFromFlow(doc.flow, slideId) };
}

/** Adds a slide at a place on the flow canvas, optionally connected to another one. */
export function addSlideAt(doc: PlanaDocument, slide: Slide, position: { x: number; y: number }, from: string | null): PlanaDocument {
  const flow = { ...doc.flow, positions: { ...doc.flow.positions, [slide.id]: position } };
  return {
    ...doc,
    slideOrder: [...doc.slideOrder, slide.id],
    slides: { ...doc.slides, [slide.id]: slide },
    flow: from ? connect(flow, from, slide.id) : flow,
  };
}

/** The playback simply follows the list, as long as nobody has drawn other connections. */
const followsList = (doc: PlanaDocument) =>
  doc.flow.edges.length === doc.slideOrder.length - 1 && defaultRoute(doc.flow).every((id, i) => id === doc.slideOrder[i]) && defaultRoute(doc.flow).length === doc.slideOrder.length;

/** Reorders the list. A hand-made flow keeps its connections. */
export function moveSlide(doc: PlanaDocument, slideId: string, toIndex: number): PlanaDocument {
  const from = doc.slideOrder.indexOf(slideId);
  const to = Math.min(doc.slideOrder.length - 1, Math.max(0, toIndex));
  if (from < 0 || from === to) return doc;
  const slideOrder = doc.slideOrder.toSpliced(from, 1).toSpliced(to, 0, slideId);
  if (!followsList(doc)) return { ...doc, slideOrder };
  return { ...doc, slideOrder, flow: moveInFlow(doc.flow, slideId, slideOrder[to - 1] ?? null) };
}

export const addAsset = (doc: PlanaDocument, asset: AssetInfo): PlanaDocument =>
  doc.assets[asset.id] ? doc : { ...doc, assets: { ...doc.assets, [asset.id]: asset } };

export function usedAssetIds(doc: PlanaDocument): Set<string> {
  const used = new Set<string>();
  for (const slide of Object.values(doc.slides)) for (const n of slide.nodes) if (n.type === "image") used.add(n.assetId);
  return used;
}
