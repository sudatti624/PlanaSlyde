/**
 * Morphing: what is on both slides moves from one place to the other, everything
 * else fades. The result is an ordinary slide with poses for every moment.
 */
import { REST, type Pose, type Poses } from "./animation";
import type { Paint, SceneNode, Slide, Stroke } from "./model";

export interface Pair { from: SceneNode; to: SceneNode }

const wordsOf = (n: SceneNode) => (n.type === "text" ? n.text.trim() : "");
const fileOf = (n: SceneNode) => (n.type === "image" || n.type === "video" || n.type === "audio" ? n.assetId : "");

/** Which objects are the same thing on both slides: by identity, then by name and content, then by either. */
export function matchNodes(from: readonly SceneNode[], to: readonly SceneNode[]): Pair[] {
  const rules: ((a: SceneNode, b: SceneNode) => boolean)[] = [
    (a, b) => a.id === b.id,
    (a, b) => a.name === b.name && wordsOf(a) === wordsOf(b) && fileOf(a) === fileOf(b),
    (a, b) => wordsOf(a) !== "" && wordsOf(a) === wordsOf(b),
    (a, b) => fileOf(a) !== "" && fileOf(a) === fileOf(b),
    (a, b) => a.name === b.name && fileOf(a) === fileOf(b),
  ];
  const left = new Set(from);
  const pairs = new Map<SceneNode, SceneNode>();
  for (const same of rules)
    for (const b of to) {
      if (pairs.has(b)) continue;
      for (const a of left)
        if (a.type === b.type && same(a, b)) {
          pairs.set(b, a);
          left.delete(a);
          break;
        }
    }
  return to.flatMap((b) => {
    const a = pairs.get(b);
    return a ? [{ from: a, to: b }] : [];
  });
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function mixColor(a: string, b: string, t: number): string {
  const part = (c: string, i: number) => Number.parseInt(c.slice(i, i + 2), 16);
  const channel = (i: number) => Math.round(Math.min(255, Math.max(0, mix(part(a, i), part(b, i), t)))).toString(16).padStart(2, "0");
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

/** The color of a gradient at any place. */
function colorAt(p: Paint, offset: number): string {
  if (p.type === "solid") return p.color;
  const next = p.stops.findIndex((s) => s.offset >= offset);
  const b = p.stops[next < 0 ? p.stops.length - 1 : next];
  const a = p.stops[Math.max(0, (next < 0 ? p.stops.length : next) - 1)];
  if (!a || !b) return "#000000";
  return b.offset <= a.offset ? b.color : mixColor(a.color, b.color, Math.min(1, Math.max(0, (offset - a.offset) / (b.offset - a.offset))));
}

export function mixPaint(a: Paint, b: Paint, t: number): Paint {
  if (t <= 0 || a === b) return a;
  if (t >= 1) return b;
  const opacity = mix(a.opacity, b.opacity, t);
  if (a.type === "solid" && b.type === "solid") return { type: "solid", color: mixColor(a.color, b.color, t), opacity };
  const angles = [a.type === "linear" ? a.angle : null, b.type === "linear" ? b.angle : null];
  const from = angles[0] ?? angles[1] ?? 0;
  const to = angles[1] ?? from;
  const offsets = [...new Set([a, b].flatMap((p) => (p.type === "linear" ? p.stops.map((s) => s.offset) : [])))].sort((x, y) => x - y);
  return { type: "linear", angle: mix(from, to, t), opacity, stops: offsets.map((offset) => ({ offset, color: mixColor(colorAt(a, offset), colorAt(b, offset), t) })) };
}

/** A missing paint or line appears out of nothing, in the color of the other. */
function mixFill(a: Paint | null, b: Paint | null, t: number): Paint | null {
  if (!a && !b) return null;
  return mixPaint(a ?? { ...(b as Paint), opacity: 0 }, b ?? { ...(a as Paint), opacity: 0 }, t);
}
function mixStroke(a: Stroke | null, b: Stroke | null, t: number): Stroke | null {
  if (!a && !b) return null;
  const from = a ?? { ...(b as Stroke), width: 0 };
  const to = b ?? { ...(a as Stroke), width: 0 };
  return { color: mixColor(from.color, to.color, t), opacity: mix(from.opacity, to.opacity, t), width: mix(from.width, to.width, t) };
}

/** The short way around. */
const mixAngle = (a: number, b: number, t: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

const frameAt = (a: SceneNode, b: SceneNode, t: number) => ({
  x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), width: Math.max(0.01, mix(a.width, b.width, t)), height: Math.max(0, mix(a.height, b.height, t)), rotation: mixAngle(a.rotation, b.rotation, t),
});

/** Objects whose content can be drawn at every moment. All others are scaled and faded into each other. */
function between(a: SceneNode, b: SceneNode, t: number): SceneNode | null {
  const frame = { ...frameAt(a, b, t), opacity: mix(a.opacity, b.opacity, t) };
  if (a.type === "shape" && b.type === "shape" && a.shape === b.shape) {
    const [p, q] = [a.cornerRadii, b.cornerRadii];
    return { ...b, ...frame, fill: mixFill(a.fill, b.fill, t), stroke: mixStroke(a.stroke, b.stroke, t), cornerRadii: [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t), mix(p[3], q[3], t)] };
  }
  if ((a.type === "image" && b.type === "image") || (a.type === "video" && b.type === "video")) {
    if (a.assetId !== b.assetId || a.fit !== b.fit) return null;
    const [p, q] = [a.cornerRadii, b.cornerRadii];
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    const [from, to] = [a.crop ?? whole, b.crop ?? whole];
    const crop = a.crop === b.crop ? b.crop : { ...to, x: mix(from.x, to.x, t), y: mix(from.y, to.y, t), width: mix(from.width, to.width, t), height: mix(from.height, to.height, t) };
    return { ...b, ...frame, crop, cornerRadii: [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t), mix(p[3], q[3], t)] };
  }
  return null;
}

const sizeOf = (n: SceneNode) => (n.type === "text" ? n.style.fontSize : Math.max(0.01, n.width));

/** The same text in the same color only has to change its size. */
const looksSame = (a: SceneNode, b: SceneNode) =>
  a.type === "text" && b.type === "text" && a.text === b.text && JSON.stringify([a.spans, a.levels]) === JSON.stringify([b.spans, b.levels]) && JSON.stringify({ ...a.style, fontSize: 0, letterSpacing: 0 }) === JSON.stringify({ ...b.style, fontSize: 0, letterSpacing: 0 })
  && Math.abs(a.width / a.style.fontSize - b.width / b.style.fontSize) < 0.02 * (b.width / b.style.fontSize);

/** Shows an object, whatever its own size is, in the frame of the moment. */
function scaled(n: SceneNode, a: SceneNode, b: SceneNode, t: number, opacity: number): Pose {
  const scale = Math.exp(mix(Math.log(sizeOf(a)), Math.log(sizeOf(b)), t)) / sizeOf(n);
  const frame = frameAt(a, b, t);
  return {
    ...REST, scale, opacity, rotation: frame.rotation - n.rotation,
    x: frame.x + frame.width / 2 - (n.x + n.width / 2), y: frame.y + frame.height / 2 - (n.y + n.height / 2),
  };
}

export interface MorphFrame { slide: Slide; poses: Poses }

const visibleIn = (poses: Poses | undefined) => (n: SceneNode) => n.visible && (poses?.get(n.id)?.visible ?? true) && (poses?.get(n.id)?.opacity ?? 1) > 0;

export interface Morph { from: Slide; to: Slide; pairs: Pair[]; leaving: SceneNode[]; entering: Set<SceneNode>; fromPoses: Poses | undefined; toPoses: Poses | undefined }

/** Finds out once per transition what belongs together. What animations hide on either slide takes no part. */
export function planMorph(from: Slide, to: Slide, fromPoses?: Poses, toPoses?: Poses): Morph {
  const old = from.nodes.filter(visibleIn(fromPoses));
  const next = to.nodes.filter(visibleIn(toPoses));
  const pairs = matchNodes(old, next);
  const [used, arrived] = [new Set(pairs.map((p) => p.from)), new Set(pairs.map((p) => p.to))];
  return { from, to, pairs, leaving: old.filter((n) => !used.has(n)), entering: new Set(next.filter((n) => !arrived.has(n))), fromPoses, toPoses };
}

const prefix = (id: string) => `from-${id}`.slice(0, 64);

/** The moment `t`, which may overshoot. Old objects go in the first half, new ones come in the second. */
export function morphAt(plan: Morph, t: number): MorphFrame {
  const part = Math.min(1, Math.max(0, t));
  const poses = new Map<string, Pose>();
  const nodes: SceneNode[] = [];
  const rest = (p: Poses | undefined, id: string) => p?.get(id) ?? REST;
  for (const n of plan.leaving) {
    const pose = rest(plan.fromPoses, n.id);
    const id = prefix(n.id);
    nodes.push({ ...n, id });
    poses.set(id, { ...pose, opacity: pose.opacity * Math.max(0, 1 - part * 2) });
  }
  const pairs = new Map(plan.pairs.map((p) => [p.to, p.from]));
  for (const b of plan.to.nodes) {
    const a = pairs.get(b);
    if (!a) {
      if (!plan.entering.has(b)) continue;
      const pose = rest(plan.toPoses, b.id);
      nodes.push(b);
      poses.set(b.id, { ...pose, opacity: pose.opacity * Math.max(0, part * 2 - 1) });
      continue;
    }
    const node = between(a, b, t);
    if (node) nodes.push(node);
    else if (looksSame(a, b)) {
      nodes.push(b);
      poses.set(b.id, scaled(b, a, b, t, 1));
    } else {
      const id = prefix(a.id);
      nodes.push({ ...a, id }, b);
      poses.set(id, scaled(a, a, b, t, 1 - part));
      poses.set(b.id, scaled(b, a, b, t, part));
    }
  }
  return { slide: { ...plan.to, id: plan.to.id, background: mixPaint(plan.from.background, plan.to.background, part), pattern: part < 0.5 ? plan.from.pattern : plan.to.pattern, nodes }, poses };
}

