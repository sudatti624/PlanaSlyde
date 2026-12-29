/**
 * Stacks: groups whose members line up by themselves with even gaps.
 * They are arranged after every change of a slide, so that nothing else has to know about them.
 */
import { boundsOf, unionBounds, type Rect } from "./geometry";
import { rotateFrame } from "./transform";
import type { SceneNode, Slide, Stack } from "./model";

const ORIGIN = { x: 0, y: 0 };
const STILL = 1e-6;

interface Item { key: string; nodes: SceneNode[]; bounds: Rect }

const depthOf = (nodes: readonly SceneNode[], group: string) => nodes.find((n) => n.groups.includes(group))?.groups.indexOf(group) ?? -1;

/** The members of a group: single objects and whole inner groups. Hidden ones take no place. */
function itemsOf(nodes: readonly SceneNode[], group: string, angle: number): Item[] {
  const depth = depthOf(nodes, group);
  const items = new Map<string, SceneNode[]>();
  for (const n of nodes) {
    if (!n.visible || n.groups[depth] !== group) continue;
    const key = n.groups[depth + 1] ?? n.id;
    const turned = angle === 0 ? n : { ...n, ...rotateFrame(n, -angle, ORIGIN) };
    const list = items.get(key);
    if (list) list.push(turned);
    else items.set(key, [turned]);
  }
  return [...items].flatMap(([key, list]) => {
    const bounds = unionBounds(list.map(boundsOf));
    return bounds ? [{ key, nodes: list, bounds }] : [];
  });
}

/** What can lie behind the others and grow with them. */
export const canBeBackdrop = (n: SceneNode | undefined): boolean =>
  n !== undefined && ((n.type === "shape" && n.shape !== "line") || n.type === "image" || n.type === "path");

const same = (a: number, b: number) => Math.abs(a - b) < STILL;
const isMoved = (now: Rect, old: Rect) => !same(now.x, old.x) || !same(now.y, old.y);
const isResized = (now: Rect, old: Rect) => !same(now.width, old.width) || !same(now.height, old.height);

function arrangeOne(before: readonly SceneNode[], nodes: readonly SceneNode[], stack: Stack): SceneNode[] | null {
  const members = nodes.filter((n) => n.groups.includes(stack.group));
  const [any] = members;
  if (!any) return null;
  // A stack that was turned as a whole is arranged along its own axes.
  const angle = members.every((n) => same(n.rotation, any.rotation)) ? any.rotation : 0;
  const items = itemsOf(nodes, stack.group, angle);
  const old = new Map(itemsOf(before, stack.group, angle).map((i) => [i.key, i.bounds]));

  const [lowest] = items;
  const back = stack.backdrop && items.length > 1 && lowest?.nodes.length === 1 && canBeBackdrop(lowest.nodes[0]) && lowest.nodes[0]?.rotation === 0 ? lowest : null;
  const content = back ? items.slice(1) : items;
  if (content.length === 0) return null;

  const row = stack.direction === "row";
  const start = (r: Rect) => (row ? r.x : r.y);
  const length = (r: Rect) => (row ? r.width : r.height);
  const middle = (r: Rect) => start(r) + length(r) / 2;
  const across = (r: Rect) => (row ? r.y : r.x);
  const breadth = (r: Rect) => (row ? r.height : r.width);

  // Whoever was dragged finds a new place among the others. Everybody else keeps the order.
  const changed = (i: Item) => {
    const was = old.get(i.key);
    return !was || isMoved(i.bounds, was) || isResized(i.bounds, was);
  };
  const all = content.every(changed);
  const dragged = (i: Item) => {
    const was = old.get(i.key);
    return !was || (!all && isMoved(i.bounds, was) && !isResized(i.bounds, was));
  };
  const place = (i: Item) => middle(old.get(i.key) ?? i.bounds);
  const known = content.some((i) => old.has(i.key));
  const order = content.filter((i) => known && !dragged(i)).sort((a, b) => place(a) - place(b));
  for (const item of content.filter((i) => !known || dragged(i)).sort((a, b) => middle(a.bounds) - middle(b.bounds))) {
    const at = order.findIndex((o) => middle(known && old.has(o.key) ? (old.get(o.key) as Rect) : o.bounds) > middle(item.bounds));
    order.splice(at < 0 ? order.length : at, 0, item);
  }

  const widest = Math.max(...content.map((i) => breadth(i.bounds)));
  const total = content.reduce((sum, i) => sum + length(i.bounds), 0) + stack.gap * (content.length - 1);
  const factor = stack.align === "start" ? 0 : stack.align === "center" ? 0.5 : 1;
  let cursor: number;
  let line: number;
  if (back) {
    cursor = start(back.bounds) + stack.padding;
    line = across(back.bounds) + stack.padding;
  } else {
    // As long as something stayed where it was, the stack does too.
    const reference = unionBounds(all ? content.map((i) => i.bounds) : [...old.values()]) ?? content[0]?.bounds;
    if (!reference) return null;
    cursor = start(reference);
    line = across(reference) + (breadth(reference) - widest) * factor;
  }

  const moved = new Map<string, SceneNode>();
  const put = (n: SceneNode) => moved.set(n.id, angle === 0 ? n : { ...n, ...rotateFrame(n, angle, ORIGIN) });
  if (back) {
    const box = { width: (row ? total : widest) + stack.padding * 2, height: (row ? widest : total) + stack.padding * 2 };
    const [n] = back.nodes;
    if (n && (!same(n.width, box.width) || !same(n.height, box.height))) put({ ...n, ...box });
  }
  for (const { nodes: list, bounds } of order) {
    const along = cursor - start(bounds);
    const cross = line + (widest - breadth(bounds)) * factor - across(bounds);
    cursor += length(bounds) + stack.gap;
    if (Math.abs(along) < STILL && Math.abs(cross) < STILL) continue;
    for (const n of list) put({ ...n, x: n.x + (row ? along : cross), y: n.y + (row ? cross : along) });
  }
  return moved.size === 0 ? null : nodes.map((n) => moved.get(n.id) ?? n);
}

/** Lines up all stacks of a slide, the inner ones first. Stacks whose group is gone are dropped. */
export function arrangeStacks(before: Slide, slide: Slide): Slide {
  if (slide.stacks.length === 0) return slide;
  const depths = new Map(slide.stacks.map((s) => [s.group, depthOf(slide.nodes, s.group)]));
  const stacks = slide.stacks.filter((s) => (depths.get(s.group) ?? -1) >= 0);
  let nodes = slide.nodes;
  for (const stack of [...stacks].sort((a, b) => (depths.get(b.group) ?? 0) - (depths.get(a.group) ?? 0)))
    nodes = arrangeOne(before.nodes, nodes, stack) ?? nodes;
  if (nodes === slide.nodes && stacks.length === slide.stacks.length) return slide;
  return { ...slide, nodes, stacks: stacks.length === slide.stacks.length ? slide.stacks : stacks };
}

/** Null turns the automatic layout off. The objects stay where they are. */
export const withStack = (slide: Slide, group: string, stack: Stack | null): Slide =>
  ({ ...slide, stacks: [...slide.stacks.filter((s) => s.group !== group), ...(stack ? [{ ...stack, group }] : [])] });

/** The stacks for copies of objects. Both lists have the same order. Copies that joined a group need nothing. */
export function copyStacks(stacks: readonly Stack[], from: readonly SceneNode[], to: readonly SceneNode[]): Stack[] {
  const groups = new Map<string, string>();
  from.forEach((n, i) => {
    // The copy can lie in more groups or in fewer, but the inner ones correspond.
    const copy = to[i]?.groups ?? [];
    n.groups.forEach((g, k) => {
      const other = copy[copy.length - n.groups.length + k];
      if (other !== undefined && other !== g) groups.set(g, other);
    });
  });
  return stacks.flatMap((s) => {
    const group = groups.get(s.group);
    return group === undefined ? [] : [{ ...s, group }];
  });
}

/** How a selection could best line up: along its longer side, with the gap it already has. */
export function suggestStack(nodes: readonly SceneNode[], group: string): Stack {
  const items = itemsOf(nodes, group, 0);
  const [lowest, ...rest] = items;
  const inside = (r: Rect, o: Rect) => r.x >= o.x - 1 && r.y >= o.y - 1 && r.x + r.width <= o.x + o.width + 1 && r.y + r.height <= o.y + o.height + 1;
  const backdrop = rest.length > 0 && lowest !== undefined && lowest.nodes.length === 1 && canBeBackdrop(lowest.nodes[0]) && rest.every((i) => inside(i.bounds, lowest.bounds));
  const content = backdrop ? rest : items;
  const spread = (axis: "x" | "y") => {
    const side = axis === "x" ? "width" : "height";
    const centers = content.map((i) => i.bounds[axis] + i.bounds[side] / 2);
    return Math.max(...centers) - Math.min(...centers);
  };
  const row = spread("x") >= spread("y");
  const area = unionBounds(content.map((i) => i.bounds));
  const used = content.reduce((sum, i) => sum + (row ? i.bounds.width : i.bounds.height), 0);
  const gap = area && content.length > 1 ? ((row ? area.width : area.height) - used) / (content.length - 1) : 0;
  const padding = backdrop && area && lowest ? Math.min(area.x - lowest.bounds.x, area.y - lowest.bounds.y) : 0;
  return { group, direction: row ? "row" : "column", gap: Math.round(Math.max(0, gap)), align: "center", backdrop, padding: Math.round(Math.max(0, padding)) };
}
