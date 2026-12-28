import { DEFAULT_TRANSITION, type Flow, type FlowEdge, type Transition } from "./model";
import { createId } from "./id";

const GAP = 240;

const edge = (from: string, to: string, isDefault: boolean, transition: Transition = DEFAULT_TRANSITION): FlowEdge => ({
  id: createId(), from, to, isDefault, allowLoop: false, transition,
});

export const defaultEdge = (flow: Flow, from: string): FlowEdge | undefined =>
  flow.edges.find((e) => e.from === from && e.isDefault);

/** Puts a slide after `previous` in playback, taking over its default connection. */
export function insertAfter(flow: Flow, slideId: string, previous: string | null, slideWidth: number): Flow {
  if (previous === null) {
    return { ...flow, startSlideId: flow.startSlideId ?? slideId, positions: { ...flow.positions, [slideId]: { x: 0, y: 0 } } };
  }
  const base = flow.positions[previous] ?? { x: 0, y: 0 };
  const taken = new Set(Object.values(flow.positions).map((p) => `${p.x},${p.y}`));
  const position = { x: base.x + slideWidth + GAP, y: base.y };
  while (taken.has(`${position.x},${position.y}`)) position.x += slideWidth + GAP;

  const outgoing = defaultEdge(flow, previous);
  const edges = flow.edges.filter((e) => e !== outgoing);
  edges.push(edge(previous, slideId, true, outgoing?.transition ?? flow.edges.at(-1)?.transition));
  if (outgoing) edges.push({ ...outgoing, from: slideId });
  return { ...flow, edges, positions: { ...flow.positions, [slideId]: position } };
}

/** Removes a slide and reconnects its predecessors to its default successor. */
export function removeFromFlow(flow: Flow, slideId: string): Flow {
  const next = defaultEdge(flow, slideId)?.to ?? null;
  const successor = next === slideId ? null : next;
  const edges: FlowEdge[] = [];
  for (const e of flow.edges) {
    if (e.from === slideId) continue;
    if (e.to !== slideId) edges.push(e);
    else if (successor && successor !== e.from && !flow.edges.some((o) => o.from === e.from && o.to === successor))
      edges.push({ ...e, to: successor });
  }
  const { [slideId]: _removed, ...positions } = flow.positions;
  return { ...flow, startSlideId: flow.startSlideId === slideId ? successor : flow.startSlideId, positions, edges };
}

/** Follows default connections from the start slide. Stops at the first repetition. */
export function defaultRoute(flow: Flow): string[] {
  const route: string[] = [];
  const seen = new Set<string>();
  let current = flow.startSlideId;
  while (current && !seen.has(current)) {
    seen.add(current);
    route.push(current);
    current = defaultEdge(flow, current)?.to ?? null;
  }
  return route;
}

/** Moves a slide in playback: behind `previous`, or to the front when null. */
export function moveInFlow(flow: Flow, slideId: string, previous: string | null): Flow {
  const kept = flow.positions[slideId] ?? { x: 0, y: 0 };
  const removed = removeFromFlow(flow, slideId);
  let next: Flow;
  if (previous === null) {
    const start = removed.startSlideId;
    next = { ...removed, startSlideId: slideId, edges: start ? [...removed.edges, edge(slideId, start, true)] : removed.edges };
  } else {
    next = insertAfter(removed, slideId, previous, 0);
  }
  return { ...next, positions: { ...next.positions, [slideId]: kept } };
}

/** Adds a connection. The first one of a slide becomes its default. */
export function connect(flow: Flow, from: string, to: string): Flow {
  if (from === to || flow.edges.some((e) => e.from === from && e.to === to)) return flow;
  return { ...flow, edges: [...flow.edges, edge(from, to, !defaultEdge(flow, from), flow.edges.at(-1)?.transition)] };
}

/** When the default connection goes, the next one of the slide takes over. */
export function disconnect(flow: Flow, edgeId: string): Flow {
  const removed = flow.edges.find((e) => e.id === edgeId);
  if (!removed) return flow;
  let edges = flow.edges.filter((e) => e !== removed);
  const heir = removed.isDefault ? edges.find((e) => e.from === removed.from) : undefined;
  if (heir) edges = edges.map((e) => (e === heir ? { ...e, isDefault: true } : e));
  return { ...flow, edges };
}

export function setDefaultEdge(flow: Flow, edgeId: string): Flow {
  const chosen = flow.edges.find((e) => e.id === edgeId);
  if (!chosen || chosen.isDefault) return flow;
  return { ...flow, edges: flow.edges.map((e) => (e.from === chosen.from ? { ...e, isDefault: e === chosen } : e)) };
}

export const updateEdge = (flow: Flow, edgeId: string, change: Partial<Pick<FlowEdge, "allowLoop" | "transition">>): Flow => ({
  ...flow,
  edges: flow.edges.map((e) => (e.id === edgeId ? { ...e, ...change } : e)),
});

export function moveSlides(flow: Flow, ids: Iterable<string>, dx: number, dy: number): Flow {
  const positions = { ...flow.positions };
  for (const id of ids) {
    const p = positions[id];
    if (p) positions[id] = { x: p.x + dx, y: p.y + dy };
  }
  return { ...flow, positions };
}

export function reachableFrom(flow: Flow, start: string | null): Set<string> {
  const seen = new Set<string>();
  const queue = start ? [start] : [];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of flow.edges) if (e.from === id) queue.push(e.to);
  }
  return seen;
}

export type FlowIssue = { kind: "unreachable"; slideId: string } | { kind: "loop"; edgeId: string; slideId: string };

/** Problems that would surprise a presenter. Marked loops are intended. */
export function flowIssues(flow: Flow, slideIds: readonly string[]): FlowIssue[] {
  const reachable = reachableFrom(flow, flow.startSlideId);
  const issues: FlowIssue[] = slideIds.filter((id) => !reachable.has(id)).map((slideId) => ({ kind: "unreachable", slideId }));
  const last = defaultRoute(flow).at(-1);
  const closing = last ? defaultEdge(flow, last) : undefined;
  if (closing && !closing.allowLoop) issues.push({ kind: "loop", edgeId: closing.id, slideId: closing.from });
  return issues;
}

/** Columns follow the distance from the start, branches go below each other. */
export function arrange(flow: Flow, slideIds: readonly string[], size: { width: number; height: number }): Flow {
  const positions: Flow["positions"] = {};
  const rows: number[] = [];
  const place = (id: string, column: number) => {
    const row = rows[column] ?? 0;
    positions[id] = { x: column * (size.width + GAP), y: row * (size.height + GAP) };
    rows[column] = row + 1;
  };
  let layer = flow.startSlideId ? [flow.startSlideId] : [];
  const seen = new Set(layer);
  let column = 0;
  for (; layer.length > 0; column++) {
    const next: string[] = [];
    for (const id of layer) {
      place(id, column);
      const outgoing = flow.edges.filter((e) => e.from === id).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      for (const e of outgoing)
        if (!seen.has(e.to)) {
          seen.add(e.to);
          next.push(e.to);
        }
    }
    layer = next;
  }
  const below = Math.max(1, ...rows);
  slideIds.filter((id) => !seen.has(id)).forEach((id, i) => {
    positions[id] = { x: i * (size.width + GAP), y: (below + 0.5) * (size.height + GAP) };
  });
  return { ...flow, positions };
}
