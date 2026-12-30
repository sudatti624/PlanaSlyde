/**
 * Components are objects that can be used many times and changed in one place.
 * Every use consists of ordinary objects that remember which part they are. What was
 * changed on one of them, such as its text, stays when the component is updated.
 */
import { boundsOf, centerOf, rotatePoint, unionBounds, type Frame, type Point } from "./geometry";
import { createId } from "./id";
import { copyAction } from "./links";
import { copyGroups, selectionUnits, ungroupNodes } from "./groups";
import type { Component, PlanaDocument, SceneNode, Slide, Stack } from "./model";
import { copyStacks } from "./stack";
import { updateSlide } from "./commands";

export interface Instance { component: string; group: string | null; nodes: SceneNode[] }

const partsOf = (component: Component) => new Map(component.nodes.map((n) => [n.id, n]));

/** The group that holds a use of a component: right outside of the groups within the component. */
function instanceGroup(doc: PlanaDocument, n: SceneNode): string | null {
  const component = n.part && doc.components[n.part.component];
  if (!component || component.nodes.length < 2) return null;
  const inner = component.nodes.find((p) => p.id === n.part?.node)?.groups.length ?? 0;
  return n.groups[n.groups.length - inner - 1] ?? null;
}

/** All uses of components on a slide. */
export function instancesOn(doc: PlanaDocument, slide: Slide): Instance[] {
  const found = new Map<string, Instance>();
  for (const n of slide.nodes) {
    if (!n.part || !doc.components[n.part.component]) continue;
    const group = instanceGroup(doc, n);
    const key = `${n.part.component}:${group ?? n.id}`;
    if (!found.has(key)) found.set(key, { component: n.part.component, group, nodes: group === null ? [n] : slide.nodes.filter((o) => o.groups.includes(group)) });
  }
  return [...found.values()];
}

/** The use of a component that the selection stands for: all of it, or something in it. */
export function instanceOf(doc: PlanaDocument, slide: Slide, ids: readonly string[]): Instance | null {
  if (ids.length === 0) return null;
  return instancesOn(doc, slide).find((i) => ids.every((id) => i.nodes.some((n) => n.id === id))) ?? null;
}

/** Objects without their place in outer groups, and as parts with their own ids. */
function define(id: string, name: string, nodes: readonly SceneNode[], stacks: readonly Stack[], group: string | null, known: ReadonlySet<string>): { component: Component; parts: Map<string, string> } {
  const parts = new Map<string, string>();
  const used = new Set<string>();
  for (const n of nodes) {
    const part = n.part?.component === id && known.has(n.part.node) && !used.has(n.part.node) ? n.part.node : used.has(n.id) || known.has(n.id) ? createId() : n.id;
    used.add(part);
    parts.set(n.id, part);
  }
  const inner = nodes.map((n) => ({ ...n, id: parts.get(n.id) ?? n.id, part: null, action: copyAction(n.action, parts), groups: group === null ? [] : n.groups.slice(n.groups.indexOf(group) + 1) }));
  const groups = new Set(group === null ? [] : [group, ...inner.flatMap((n) => n.groups)]);
  return { component: { id, name, nodes: inner, group, stacks: stacks.filter((s) => groups.has(s.group)) }, parts };
}

const mark = (nodes: readonly SceneNode[], component: string, parts: ReadonlyMap<string, string>) =>
  nodes.map((n) => {
    const node = parts.get(n.id);
    return node === undefined ? n : { ...n, part: { component, node } };
  });

/** The selection has to be one object or one whole group. */
export function createComponent(doc: PlanaDocument, slideId: string, ids: readonly string[], name: string): PlanaDocument {
  const slide = doc.slides[slideId];
  const [unit, ...others] = selectionUnits(slide?.nodes ?? [], ids);
  if (!slide || !unit || others.length > 0) return doc;
  const nodes = slide.nodes.filter((n) => unit.ids.includes(n.id));
  const { component, parts } = define(createId(), name, nodes, slide.stacks, unit.group, new Set());
  return updateSlide({ ...doc, components: { ...doc.components, [component.id]: component } }, slideId, (s) => ({ ...s, nodes: mark(s.nodes, component.id, parts) }));
}

/** Objects for a new use of a component, with its middle at a point. */
export function placeComponent(component: Component, at: Point): { nodes: SceneNode[]; stacks: Stack[] } {
  const bounds = unionBounds(component.nodes.map(boundsOf));
  const middle = bounds ? centerOf(bounds) : at;
  const outer = component.group === null || component.nodes.length < 2 ? [] : [component.group];
  const originals = component.nodes.map((n) => ({ ...n, groups: [...outer, ...n.groups] }));
  const groups = copyGroups(originals, originals);
  const ids = new Map(originals.map((n) => [n.id, createId()]));
  const nodes = originals.map((n) => ({
    ...n, id: ids.get(n.id) ?? n.id, action: copyAction(n.action, ids), x: n.x + at.x - middle.x, y: n.y + at.y - middle.y, groups: groups(n.groups), part: { component: component.id, node: n.id },
  }));
  return { nodes, stacks: copyStacks(component.stacks, originals, nodes) };
}

type Place = (frame: Frame) => Frame;

const cornerOf = (f: Frame): Point => {
  const c = centerOf(f);
  const corner = rotatePoint({ x: -f.width / 2, y: -f.height / 2 }, f.rotation);
  return { x: c.x + corner.x, y: c.y + corner.y };
};

/** Moves, turns and scales frames so that the point `from` comes to lie on `to`. */
const placeBy = (from: Point, to: Point, scale: number, turn: number): Place => (f) => {
  const c = centerOf(f);
  const offset = rotatePoint({ x: (c.x - from.x) * scale, y: (c.y - from.y) * scale }, turn);
  const width = f.width * scale;
  const height = f.height * scale;
  return { x: to.x + offset.x - width / 2, y: to.y + offset.y - height / 2, width, height, rotation: f.rotation + turn };
};

/** Where a use of a component is. Only what all parts have in common belongs to the place, the rest was changed on them. */
function placement(old: Component, nodes: readonly SceneNode[]): { from: Point; to: Point; scale: number; turn: number } {
  const parts = partsOf(old);
  const pairs = nodes.flatMap((n) => {
    const part = n.part?.component === old.id ? parts.get(n.part.node) : undefined;
    return part ? [{ n, part, scale: part.width > 0 ? n.width / part.width : 1, turn: n.rotation - part.rotation }] : [];
  });
  const [best] = pairs.toSorted((a, b) => b.part.width * b.part.height - a.part.width * a.part.height);
  if (!best) return { from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, scale: 1, turn: 0 };
  const scale = pairs.every((p) => Math.abs(p.scale - best.scale) < 0.01 * best.scale) ? best.scale : 1;
  const turn = pairs.every((p) => Math.abs(p.turn - best.turn) < 0.01) ? best.turn : 0;
  return { from: cornerOf(best.part), to: cornerOf(best.n), scale, turn };
}

const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Takes over what changed from `old` to `next`, except where `mine` differs from `old`. */
function merge(mine: Record<string, unknown>, old: Record<string, unknown>, next: Record<string, unknown>, skip: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...mine };
  for (const [key, value] of Object.entries(next)) {
    if (skip.has(key) || equal(value, old[key])) continue;
    const own = mine[key];
    if (equal(own, old[key])) out[key] = value;
    // A text can have a color of its own and still take over a new size.
    else if (key === "style" && isRecord(own) && isRecord(value) && isRecord(old[key])) out[key] = merge(own, old[key], value, new Set());
  }
  return out;
}

const FRAME = ["x", "y", "width", "height", "rotation"] as const;
const OWN = new Set<string>(["id", "groups", "part", "type", ...FRAME]);

function updatePart(mine: SceneNode, old: SceneNode, next: SceneNode, was: Place, will: Place): SceneNode {
  if (mine.type !== next.type || old.type !== next.type) return { ...next, ...will(next), id: mine.id, groups: mine.groups, part: mine.part };
  const expected = was(old);
  // The height of a text follows from its words, so it says nothing about being moved.
  const keys = FRAME.filter((k) => k !== "height" || mine.type !== "text");
  const inPlace = keys.every((k) => Math.abs(mine[k] - expected[k]) < 0.5);
  const target = will(next);
  const frame = inPlace ? { ...target, ...(mine.type === "text" && { height: mine.height }) } : {};
  return { ...(merge(mine as unknown as Record<string, unknown>, old as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, OWN) as unknown as SceneNode), ...frame };
}

/** Brings one use of a component up to date. */
function rebuild(slide: Slide, instance: Instance, old: Component, next: Component, reset: boolean): Slide {
  const { from, to, scale, turn } = placement(old, instance.nodes);
  const place = placeBy(from, to, scale, turn);
  const before = partsOf(old);
  const after = partsOf(next);
  const mine = new Map<string, SceneNode>();
  for (const n of instance.nodes) if (n.part?.component === old.id && !mine.has(n.part.node)) mine.set(n.part.node, n);
  const first = instance.nodes[0];
  const outer = first && instance.group !== null ? first.groups.slice(0, first.groups.indexOf(instance.group)) : (first?.groups ?? []);
  // A component that was a single object and has become several needs a group.
  const group = next.nodes.length < 2 ? null : (instance.group ?? createId());
  const inner = new Map<string, string>();
  for (const [part, n] of mine) before.get(part)?.groups.forEach((g, i, path) => inner.set(g, n.groups[n.groups.length - path.length + i] ?? createId()));
  const innerGroup = (g: string) => {
    const known = inner.get(g) ?? createId();
    inner.set(g, known);
    return known;
  };
  const fresh = next.nodes.map((part): SceneNode => {
    const own = mine.get(part.id);
    const base = before.get(part.id);
    const groups = [...outer, ...(group === null ? [] : [group]), ...part.groups.map(innerGroup)];
    const link = { component: next.id, node: part.id };
    if (own && base && !reset) return { ...updatePart(own, base, part, place, place), groups, part: link };
    return { ...part, ...place(part), id: own?.id ?? createId(), groups, part: link };
  });
  // In the definition, buttons name the parts.
  const placed = new Map(fresh.map((n) => [n.part?.node ?? "", n.id]));
  fresh.forEach((n, i) => {
    fresh[i] = { ...n, action: copyAction(n.action, placed) };
  });
  // Things that somebody put into this one only.
  const kept = instance.nodes.filter((n) => n.part?.component !== old.id || (mine.get(n.part.node) !== n && after.has(n.part.node)));
  const ids = new Set(instance.nodes.map((n) => n.id));
  const top = slide.nodes.findLastIndex((n) => ids.has(n.id));
  const nodes = slide.nodes.flatMap((n, i) => (i === top ? [...fresh, ...kept] : ids.has(n.id) ? [] : [n]));
  const present = new Set(nodes.map((n) => n.id));
  const stackGroup = (g: string) => (g === next.group ? group : inner.get(g)) ?? null;
  const mineStacks = new Set([group, ...inner.values()]);
  const stacks = [
    ...slide.stacks.filter((s) => !mineStacks.has(s.group) && s.group !== instance.group),
    ...next.stacks.flatMap((s) => {
      const g = stackGroup(s.group);
      return g === null ? [] : [{ ...s, group: g }];
    }),
  ];
  return { ...slide, nodes, stacks, animations: slide.animations.filter((a) => present.has(a.nodeId)) };
}

/** Makes one use the new component. All others follow, but keep what was changed on them. */
export function updateComponent(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  const slide = doc.slides[slideId];
  const source = slide && instanceOf(doc, slide, ids);
  const old = source && doc.components[source.component];
  if (!slide || !source || !old) return doc;
  // Its own part ids are only found again as long as the old component is known.
  // The place and the angle of this use are its own. Its size is part of the new look.
  const { from, to, turn } = placement(old, source.nodes);
  const back = placeBy(to, from, 1, -turn);
  const { component, parts } = define(old.id, old.name, source.nodes.map((n) => ({ ...n, ...back(n) })), slide.stacks, source.group, new Set(old.nodes.map((n) => n.id)));
  let next: PlanaDocument = doc;
  for (const s of Object.values(doc.slides)) {
    const others = instancesOn(doc, s).filter((i) => i.component === old.id && !(s.id === slideId && i.group === source.group && i.nodes[0]?.id === source.nodes[0]?.id));
    if (others.length > 0) next = updateSlide(next, s.id, (current) => others.reduce((c, i) => rebuild(c, i, old, component, false), current));
  }
  next = updateSlide(next, slideId, (s) => ({ ...s, nodes: mark(s.nodes, old.id, parts) }));
  return { ...next, components: { ...next.components, [old.id]: component } };
}

/** The first locked object that `updateComponent` would change: one in any other use. */
export function lockedElsewhere(doc: PlanaDocument, slideId: string, ids: readonly string[]): SceneNode | null {
  const slide = doc.slides[slideId];
  const source = slide && instanceOf(doc, slide, ids);
  if (!source) return null;
  const own = new Set(source.nodes.map((n) => n.id));
  return Object.values(doc.slides)
    .flatMap((s) => instancesOn(doc, s).filter((i) => i.component === source.component && !(s.id === slideId && i.nodes.some((n) => own.has(n.id)))))
    .flatMap((i) => i.nodes).find((n) => n.locked) ?? null;
}

/** Gives one use of a component its original look. */
export function resetInstance(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  return updateSlide(doc, slideId, (s) => {
    const instance = instanceOf(doc, s, ids);
    const component = instance && doc.components[instance.component];
    return component ? rebuild(s, instance, component, component, true) : s;
  });
}

/** Turns one use into ordinary objects. */
export function detachInstance(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  return updateSlide(doc, slideId, (s) => {
    const instance = instanceOf(doc, s, ids);
    if (!instance) return s;
    const own = new Set(instance.nodes.map((n) => n.id));
    return { ...s, nodes: s.nodes.map((n) => (own.has(n.id) && n.part?.component === instance.component ? { ...n, part: null } : n)) };
  });
}

/** Ungrouping a use of a component makes ordinary objects of it. */
export function ungroup(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  const slide = doc.slides[slideId];
  if (!slide) return doc;
  const groups = new Set(selectionUnits(slide.nodes, ids).map((u) => u.group));
  const own = new Set(instancesOn(doc, slide).filter((i) => i.group !== null && groups.has(i.group)).flatMap((i) => i.nodes.map((n) => n.id)));
  const next = ungroupNodes(doc, slideId, ids);
  return own.size === 0 ? next : updateSlide(next, slideId, (s) => ({ ...s, nodes: s.nodes.map((n) => (own.has(n.id) && n.part ? { ...n, part: null } : n)) }));
}

export const renameComponent = (doc: PlanaDocument, id: string, name: string): PlanaDocument => {
  const component = doc.components[id];
  return !component || component.name === name || !name ? doc : { ...doc, components: { ...doc.components, [id]: { ...component, name } } };
};

/** Its uses stay as ordinary objects. */
export function removeComponent(doc: PlanaDocument, id: string): PlanaDocument {
  if (!doc.components[id]) return doc;
  const { [id]: _removed, ...components } = doc.components;
  const slides = Object.fromEntries(Object.entries(doc.slides).map(([key, s]) =>
    [key, s.nodes.some((n) => n.part?.component === id) ? { ...s, nodes: s.nodes.map((n) => (n.part?.component === id ? { ...n, part: null } : n)) } : s]));
  return { ...doc, components, slides };
}

export const countInstances = (doc: PlanaDocument, id: string): number =>
  Object.values(doc.slides).reduce((sum, s) => sum + instancesOn(doc, s).filter((i) => i.component === id).length, 0);
