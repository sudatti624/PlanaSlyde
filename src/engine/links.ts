/** What objects do when they are clicked during a presentation. */
import { REST, type Pose, type Poses } from "./animation";
import { defaultRoute } from "./flow";
import { DEFAULT_TRANSITION, type FlowEdge, type NodeAction, type PlanaDocument, type SceneNode } from "./model";

/** Makes an address out of what people type. Null when it cannot be one. */
export function readAddress(text: string): string | null {
  const value = text.trim();
  if (value === "" || /\s/.test(value)) return null;
  const address = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(value) ? value : /^[^@/]+@[^@/]+\.[^@/]+$/.test(value) ? `mailto:${value}` : `https://${value}`;
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  // Everything else could start programs or open files of this computer.
  if (!["https:", "http:", "mailto:"].includes(url.protocol)) return null;
  return url.protocol === "mailto:" || url.hostname.includes(".") || url.hostname === "localhost" ? url.href : null;
}

/** The nodes that a button shows and hides, as they are at the beginning. */
const targetsOf = (nodes: readonly SceneNode[]) => new Set(nodes.flatMap((n) => (n.action?.type === "toggle" ? n.action.nodes : [])));

/**
 * An object that is hidden in the design and has a button that shows it waits for the
 * button. Returns a document in which it can be shown, and which ones wait.
 */
export function withHidden(doc: PlanaDocument): { doc: PlanaDocument; waiting: ReadonlyMap<string, ReadonlySet<string>> } {
  const waiting = new Map<string, ReadonlySet<string>>();
  const slides = Object.fromEntries(Object.entries(doc.slides).map(([id, s]) => {
    const targets = targetsOf(s.nodes);
    const hidden = new Set(s.nodes.filter((n) => !n.visible && targets.has(n.id)).map((n) => n.id));
    if (hidden.size === 0) return [id, s];
    waiting.set(id, hidden);
    return [id, { ...s, nodes: s.nodes.map((n) => (hidden.has(n.id) ? { ...n, visible: true } : n)) }];
  }));
  return { doc: waiting.size > 0 ? { ...doc, slides } : doc, waiting };
}

export function withToggles(poses: Poses, toggles: ReadonlyMap<string, boolean>): Poses {
  if (toggles.size === 0) return poses;
  const result = new Map<string, Pose>(poses);
  for (const [id, visible] of toggles) {
    const pose = poses.get(id);
    // A button is stronger than an entrance that has not begun.
    if (!visible) result.set(id, { ...(pose ?? REST), visible: false });
    else if (pose && !pose.visible) result.set(id, REST);
  }
  return result;
}

const LINK = "link:";
/** The way that a link takes: the connection of the flow, or a short one of its own. */
export function linkEdge(doc: PlanaDocument, from: string, to: string): FlowEdge | null {
  if (!doc.slides[to] || from === to) return null;
  return doc.flow.edges.find((e) => e.from === from && e.to === to)
    ?? { id: `${LINK}${from}:${to}`, from, to, isDefault: false, allowLoop: true, transition: { ...DEFAULT_TRANSITION, type: "fade", duration: 350 } };
}
export function edgeById(doc: PlanaDocument, id: string | null): FlowEdge | null {
  if (!id?.startsWith(LINK)) return doc.flow.edges.find((e) => e.id === id) ?? null;
  const [from = "", to = ""] = id.slice(LINK.length).split(":");
  return linkEdge(doc, from, to);
}

/** The slide at the end of the way that the presentation usually takes. */
export const lastSlide = (doc: PlanaDocument): string | null => defaultRoute(doc.flow).at(-1) ?? null;

/** Copies point to each other instead of to the originals. */
export const copyAction = (action: NodeAction | null, ids: ReadonlyMap<string, string>): NodeAction | null =>
  action?.type === "toggle" ? { ...action, nodes: action.nodes.map((id) => ids.get(id) ?? id) } : action;
