/**
 * Groups are paths on the objects, from the outermost group inwards. An object
 * without groups has an empty path. Nothing else has to be kept in step.
 */
import { createId } from "./id";
import type { PlanaDocument, SceneNode } from "./model";
import { updateSlide } from "./commands";

export const MAX_GROUP_DEPTH = 8;

const startsWith = (path: readonly string[], scope: readonly string[]) => scope.every((g, i) => path[i] === g);

/**
 * What a click on an object means. `scope` is the group the user has entered:
 * inside of it, its members are picked one by one, outside whole groups are.
 */
export function pickUnit(nodes: readonly SceneNode[], node: SceneNode, scope: readonly string[]): { ids: string[]; scope: readonly string[] } {
  const inside = startsWith(node.groups, scope) ? scope : [];
  const group = node.groups[inside.length];
  const ids = group === undefined ? [node.id] : nodes.filter((n) => n.groups.includes(group)).map((n) => n.id);
  return { ids, scope: inside };
}

export interface Unit { group: string | null; ids: string[] }

/** The selection as the user sees it: complete groups count as one thing. */
export function selectionUnits(nodes: readonly SceneNode[], ids: readonly string[]): Unit[] {
  const selected = new Set(ids);
  const partial = new Set(nodes.filter((n) => !selected.has(n.id)).flatMap((n) => n.groups));
  const units = new Map<string, Unit>();
  for (const n of nodes) {
    if (!selected.has(n.id)) continue;
    const group = n.groups.find((g) => !partial.has(g)) ?? null;
    const key = group ?? n.id;
    const unit = units.get(key);
    if (unit) unit.ids.push(n.id);
    else units.set(key, { group, ids: [n.id] });
  }
  return [...units.values()];
}

function commonScope(nodes: readonly SceneNode[]): string[] {
  const [first] = nodes;
  if (!first) return [];
  const end = first.groups.findIndex((g, i) => nodes.some((n) => n.groups[i] !== g));
  return end < 0 ? [...first.groups] : first.groups.slice(0, end);
}

export const canGroup = (nodes: readonly SceneNode[], ids: readonly string[]) =>
  selectionUnits(nodes, ids).length > 1 && nodes.every((n) => !ids.includes(n.id) || n.groups.length < MAX_GROUP_DEPTH);
export const canUngroup = (nodes: readonly SceneNode[], ids: readonly string[]) => selectionUnits(nodes, ids).some((u) => u.group !== null);

/** Members move together in the painting order, to the place of the topmost one. */
export function groupNodes(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  return updateSlide(doc, slideId, (s) => {
    if (!canGroup(s.nodes, ids)) return s;
    const members = s.nodes.filter((n) => ids.includes(n.id));
    const depth = commonScope(members).length;
    const group = createId();
    const last = s.nodes.lastIndexOf(members.at(-1) as SceneNode);
    const grouped = members.map((n) => ({ ...n, groups: n.groups.toSpliced(depth, 0, group) }));
    const rest = (n: SceneNode) => !ids.includes(n.id);
    return { ...s, nodes: [...s.nodes.slice(0, last).filter(rest), ...grouped, ...s.nodes.slice(last + 1).filter(rest)] };
  });
}

/** Dissolves the outermost level of every selected group. */
export function ungroupNodes(doc: PlanaDocument, slideId: string, ids: readonly string[]): PlanaDocument {
  return updateSlide(doc, slideId, (s) => {
    const groups = new Set(selectionUnits(s.nodes, ids).flatMap((u) => (u.group === null ? [] : [u.group])));
    if (groups.size === 0) return s;
    return { ...s, nodes: s.nodes.map((n) => (n.groups.some((g) => groups.has(g)) ? { ...n, groups: n.groups.filter((g) => !groups.has(g)) } : n)) };
  });
}

/** New groups for copies. Groups that were copied only in part keep their id: the copy joins them. */
export function copyGroups(nodes: readonly SceneNode[], all: readonly SceneNode[]): (path: readonly string[]) => string[] {
  const count = (list: readonly SceneNode[], group: string) => list.filter((n) => n.groups.includes(group)).length;
  const ids = new Map<string, string>();
  for (const group of new Set(nodes.flatMap((n) => n.groups)))
    ids.set(group, all === nodes || count(all, group) <= count(nodes, group) ? createId() : group);
  return (path) => path.map((g) => ids.get(g) ?? g);
}
