/**
 * Animations as pure functions of time. The state of a slide follows from the
 * moments at which its steps began, never from the frame before, so the
 * presentation, the preview and an export show the same thing at any frame rate.
 */
import { EASINGS, ease } from "./easing";
import { createId } from "./id";
import { EMPHASIS_PRESETS, TRANSIT_PRESETS, type AnimatedProperty, type Animation, type AnimationPreset, type Easing, type SceneNode, type Slide, type Track } from "./model";

export type Pose = Record<AnimatedProperty, number> & { visible: boolean };
export type Poses = ReadonlyMap<string, Pose>;

export const REST: Readonly<Pose> = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, insetLeft: 0, insetRight: 0, insetTop: 0, insetBottom: 0, visible: true };

const FACTORS: ReadonlySet<AnimatedProperty> = new Set(["scale", "opacity"]);
const INSETS: ReadonlySet<AnimatedProperty> = new Set(["insetLeft", "insetRight", "insetTop", "insetBottom"]);
const VECTORS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] } as const;

// Presets

const track = (property: AnimatedProperty, ...values: number[]): Track => ({
  property, keys: values.map((value, i) => ({ at: values.length === 1 ? 0 : i / (values.length - 1), value })),
});

type Size = { width: number; height: number };

/** Tracks that bring an object from somewhere to its place. Played backwards to let it leave. */
function arrival(a: Animation, node: SceneNode, slide: Size): Track[] {
  const [dx, dy] = VECTORS[a.direction];
  const from = (distance: number) => [track("x", -dx * distance, 0), track("y", -dy * distance, 0)].filter((_, i) => (i === 0 ? dx : dy) !== 0);
  const fade = track("opacity", 0, 1);
  switch (a.preset) {
    case "fade":
      return [fade];
    case "move":
      return [...from(slide.height * 0.1 * a.amount), fade];
    case "fly": {
      // Just far enough to be out of sight, also when rotated.
      const reach = Math.hypot(node.width, node.height) / 2;
      const [cx, cy] = [node.x + node.width / 2, node.y + node.height / 2];
      return from({ left: slide.width - cx, right: cx, up: slide.height - cy, down: cy }[a.direction] + reach);
    }
    case "zoom":
      return [track("scale", Math.max(0, 1 - 0.5 * a.amount), 1), fade];
    case "wipe":
      return [track(({ left: "insetLeft", right: "insetRight", up: "insetTop", down: "insetBottom" } as const)[a.direction], 1, 0)];
    case "spin":
      return [track("rotation", (a.direction === "left" ? 180 : -180) * a.amount, 0), track("scale", 0, 1), fade];
    default:
      return [];
  }
}

const reversed = (t: Track): Track => ({ ...t, keys: t.keys.map((k) => ({ at: 1 - k.at, value: k.value })).reverse() });

/** Leaving to the right means arriving from the right in reverse, which is a movement to the left. */
const OPPOSITE = { left: "right", right: "left", up: "down", down: "up" } as const;
const wipeOut = { left: "insetRight", right: "insetLeft", up: "insetBottom", down: "insetTop" } as const;

/** The keyframes behind an animation. */
export function tracksOf(a: Animation, node: SceneNode, slide: Size): Track[] {
  const [dx, dy] = VECTORS[a.direction];
  const m = a.amount;
  if (a.preset === "keyframes") return a.tracks;
  if (a.kind === "in") return arrival(a, node, slide);
  if (a.kind === "out") {
    if (a.preset === "wipe") return [track(wipeOut[a.direction], 0, 1)];
    return arrival({ ...a, direction: OPPOSITE[a.direction] }, node, slide).map(reversed);
  }
  switch (a.preset) {
    case "pulse":
      return [track("scale", 1, 1 + 0.12 * m, 1)];
    case "shake":
      return [track("x", ...[0, -1, 1, -1, 1, -0.5, 0].map((v) => v * 18 * m))];
    case "wiggle":
      return [track("rotation", ...[0, -1, 1, -1, 1, 0].map((v) => v * 5 * m))];
    case "flash":
      return [track("opacity", 1, Math.max(0, 1 - 0.8 * m), 1)];
    case "float":
      return [track(dx === 0 ? "y" : "x", 0, (dx + dy) * 24 * m, 0)];
    case "turn":
      return [track("rotation", 0, (a.direction === "left" ? -360 : 360) * m)];
    case "grow":
      return [track("scale", 1, 1 + 0.25 * m)];
    case "travel":
      return [track(dx === 0 ? "y" : "x", 0, (dx + dy) * slide.width * 0.2 * m)];
    default:
      return [];
  }
}

export const presetsOf = (kind: Animation["kind"]): readonly AnimationPreset[] => (kind === "emphasis" ? EMPHASIS_PRESETS : TRANSIT_PRESETS);

const smooth: Easing = { type: "bezier", points: [...EASINGS.smooth] };
const linear: Easing = { type: "bezier", points: [...EASINGS.linear] };
const arrive: Easing = { type: "bezier", points: [0.16, 1, 0.3, 1] };
const leave: Easing = { type: "bezier", points: [0.7, 0, 0.84, 0] };

type Settings = Pick<Animation, "duration" | "repeat" | "easing" | "direction">;

function defaults(kind: Animation["kind"], preset: AnimationPreset): Settings {
  const base: Settings = { duration: 700, repeat: 1, direction: "up", easing: kind === "in" ? arrive : kind === "out" ? leave : smooth };
  switch (preset) {
    case "appear":
      return { ...base, duration: 0 };
    case "wipe":
      return { ...base, direction: "right", easing: smooth };
    case "zoom":
      return kind === "in" ? { ...base, duration: 900, easing: { type: "spring", bounce: 0.4 } } : base;
    case "shake":
    case "wiggle":
      return { ...base, duration: 600 };
    case "float":
      return { ...base, duration: 3000, repeat: 0 };
    case "turn":
      return { ...base, duration: 1200, direction: "right", easing: linear };
    case "travel":
      return { ...base, duration: 1000, direction: "right" };
    default:
      return base;
  }
}

export const createAnimation = (nodeId: string, kind: Animation["kind"], preset: AnimationPreset, trigger: Animation["trigger"] = "click"): Animation => ({
  id: createId(), nodeId, kind, preset, amount: 1, tracks: [], trigger, delay: 0, ...defaults(kind, preset),
});

/** Another preset for the same moment. */
export const changePreset = (a: Animation, kind: Animation["kind"], preset: AnimationPreset): Animation => ({
  ...createAnimation(a.nodeId, kind, preset, a.trigger), id: a.id, delay: a.delay,
});

/** Turns a preset into keyframes that can be edited one by one. */
export const toKeyframes = (a: Animation, node: SceneNode, slide: Size): Animation =>
  a.preset === "keyframes" ? a : { ...a, preset: "keyframes", tracks: tracksOf(a, node, slide) };

// Timeline

export interface TimelineItem {
  animation: Animation;
  tracks: Track[];
  step: number;
  /** Milliseconds from the beginning of the step. */
  start: number;
  end: number;
  endless: boolean;
}
/** Step 0 runs by itself when the slide appears. Each further step waits for the presenter. */
export interface Timeline { items: TimelineItem[]; steps: { duration: number }[] }

export function buildTimeline(slide: Slide, size: Size): Timeline {
  const nodes = new Map(slide.nodes.map((n) => [n.id, n]));
  const steps = [{ duration: 0 }];
  const items: TimelineItem[] = [];
  let anchor = 0;
  for (const animation of slide.animations) {
    const node = nodes.get(animation.nodeId);
    if (!node) continue;
    let step = steps[steps.length - 1] as { duration: number };
    if (animation.trigger === "click") {
      step = { duration: 0 };
      steps.push(step);
      anchor = 0;
    } else if (animation.trigger === "after") anchor = step.duration;
    const emphasis = animation.kind === "emphasis";
    const endless = emphasis && animation.repeat === 0 && animation.duration > 0;
    const start = anchor + animation.delay;
    const end = start + animation.duration * (emphasis ? Math.max(1, animation.repeat) : 1);
    step.duration = Math.max(step.duration, end);
    items.push({ animation, tracks: tracksOf(animation, node, size), step: steps.length - 1, start, end, endless });
  }
  return { items, steps };
}

function valueAt({ keys }: Track, easing: Easing, time: number): number {
  const next = keys.findIndex((k) => k.at > time);
  const b = keys[next];
  const a = keys[next < 0 ? keys.length - 1 : next - 1];
  if (!a) return b?.value ?? 0;
  if (!b) return a.value;
  return a.value + (b.value - a.value) * ease(easing, (time - a.at) / (b.at - a.at));
}

/**
 * State of all animated objects. `starts` holds the time at which each step
 * began. Steps that are missing have not been reached yet.
 */
export function evaluate(timeline: Timeline, starts: readonly number[], now: number): Poses {
  const poses = new Map<string, Pose>();
  for (const { animation, tracks, step, start, end, endless } of timeline.items) {
    let pose = poses.get(animation.nodeId);
    if (!pose) {
      // The first entrance or exit tells whether the object is there from the beginning.
      const first = timeline.items.find((i) => i.animation.nodeId === animation.nodeId && i.animation.kind !== "emphasis");
      pose = { ...REST, visible: first?.animation.kind !== "in" };
      poses.set(animation.nodeId, pose);
    }
    const begin = starts[step];
    if (begin === undefined || now - begin < start) continue;
    const elapsed = now - begin - start;
    const ended = !endless && now - begin >= end;
    if (animation.kind === "in") pose.visible = true;
    if (animation.kind === "out" && ended) pose.visible = false;
    // Entrances end at the design and exits are out of sight. Only an emphasis leaves something behind.
    if (ended && animation.kind !== "emphasis") continue;
    const time = ended || animation.duration === 0 ? 1 : (elapsed / animation.duration) % 1;
    for (const t of tracks) {
      const value = valueAt(t, animation.easing, time);
      if (FACTORS.has(t.property)) pose[t.property] *= value;
      else if (INSETS.has(t.property)) pose[t.property] = Math.min(1, Math.max(pose[t.property], value));
      else pose[t.property] += value;
    }
  }
  return poses;
}

/** Times at which the steps begin when nobody has to click. */
export function stepOffsets({ steps }: Timeline): number[] {
  let total = 0;
  return steps.map(({ duration }) => (total += duration) - duration);
}

export const totalDuration = ({ steps }: Timeline): number => steps.reduce((sum, s) => sum + s.duration, 0);

/** The state at a point on the time ruler. */
export const evaluateAt = (timeline: Timeline, time: number): Poses =>
  evaluate(timeline, stepOffsets(timeline).filter((start, i) => i === 0 || start <= time), time);

/** Whether the picture still changes by itself. */
export const isMoving = (timeline: Timeline, starts: readonly number[], now: number): boolean =>
  timeline.items.some((i) => {
    const begin = starts[i.step];
    return begin !== undefined && (i.endless || now - begin < i.end);
  });
