import type { Flow, FlowEdge } from "./model";
import { createId } from "./id";

const GAP = 240;

const edge = (from: string, to: string, isDefault: boolean): FlowEdge => ({ id: createId(), from, to, isDefault });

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
  edges.push(edge(previous, slideId, true));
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
  return { startSlideId: flow.startSlideId === slideId ? successor : flow.startSlideId, positions, edges };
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
