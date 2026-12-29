/**
 * Animations as pure functions of time. The state of a slide follows from the
 * moments at which its steps began, never from the frame before, so the
 * presentation, the preview and an export show the same thing at any frame rate.
 */
import { EASINGS, ease } from "./easing";
import { createId } from "./id";
import { EMPHASIS_PRESETS, TRANSIT_PRESETS, type AnimatedProperty, type Animation, type AnimationPreset, type Easing, type SceneNode, type Slide, type TextUnit, type Track } from "./model";

/** A movement that the lines, words or letters of a text make one after the other. */
export interface PartMotion { kind: Animation["kind"]; tracks: readonly Track[]; easing: Easing; unit: Exclude<TextUnit, "object">; stagger: number; instant: boolean; time: number }

export type Pose = Record<AnimatedProperty, number> & { visible: boolean; /** For tint. */ color: string; parts: readonly PartMotion[] };
export type Poses = ReadonlyMap<string, Pose>;

export const REST: Readonly<Pose> = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, insetLeft: 0, insetRight: 0, insetTop: 0, insetBottom: 0, blur: 0, draw: 1, tint: 0, visible: true, color: "#000000", parts: [] };

const FACTORS: ReadonlySet<AnimatedProperty> = new Set(["scale", "opacity", "draw"]);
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
    case "blur":
      return [track("blur", 40 * a.amount, 0), fade];
    case "draw":
      // Only what has an outline can be drawn.
      return node.type === "path" || node.type === "shape" ? [track("draw", 0, 1)] : [track("insetRight", 1, 0)];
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
    case "tint":
      return [track("tint", 0, Math.min(1, m))];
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
    case "draw":
      return { ...base, duration: 1500, easing: smooth };
    case "blur":
      return { ...base, duration: 900 };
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
  id: createId(), nodeId, kind, preset, amount: 1, tracks: [], trigger, delay: 0, unit: "object", stagger: 0.15, color: "#FF5798", ...defaults(kind, preset),
});

/** These look the same or make no sense for parts of a text. */
const WHOLE: ReadonlySet<AnimationPreset> = new Set(["wipe", "draw", "travel", "tint", "keyframes"]);
export const hasParts = (preset: AnimationPreset) => !WHOLE.has(preset);

const PER_PART = { line: 260, word: 110, letter: 45 };
const STAGGER = { object: 0.15, line: 0.5, word: 0.35, letter: 0.15 };
const letters = new Intl.Segmenter("ja", { granularity: "grapheme" });
const words = new Intl.Segmenter("ja", { granularity: "word" });

/** The parts of one line of a text, as offsets into it. Spaces and marks belong to the word before them. */
export function partsOfLine(line: string, unit: PartMotion["unit"]): { start: number; end: number }[] {
  if (line.trim() === "") return [];
  if (unit === "line") return [{ start: 0, end: line.length }];
  const parts: { start: number; end: number }[] = [];
  for (const { index, segment, isWordLike } of (unit === "word" ? words : letters).segment(line) as Iterable<Intl.SegmentData & { isWordLike?: boolean }>) {
    const last = parts.at(-1);
    const end = index + segment.length;
    if (last && (segment.trim() === "" || (unit === "word" && !isWordLike))) last.end = end;
    else parts.push({ start: last ? index : 0, end });
  }
  return parts;
}

/** Another way to split the text, with a duration that suits its length. */
export function splitText(a: Animation, unit: TextUnit, text: string): Animation {
  const { duration } = defaults(a.kind, a.preset);
  if (unit === "object") return { ...a, unit, duration, stagger: STAGGER.object };
  const count = text.split("\n").reduce((n, line) => n + partsOfLine(line, unit).length, 0);
  const instant = a.preset === "appear";
  return { ...a, unit, stagger: STAGGER[unit], duration: Math.round(Math.min(8000, (instant ? 0 : Math.max(400, Math.min(duration, 1200))) + count * PER_PART[unit])) };
}

/** Where one of `count` parts is on its way, in 0..1. All of them together take the whole time. */
function partTime({ time, stagger, instant }: PartMotion, index: number, count: number): number {
  if (instant) return time >= (index + 1) / count ? 1 : 0;
  const length = 1 / (1 + (count - 1) * stagger);
  return Math.min(1, Math.max(0, (time - index * stagger * length) / length));
}

/** The state of one part of a text, relative to its place. */
export function partPose(motions: readonly PartMotion[], index: number, count: number): Pose {
  const pose: Pose = { ...REST };
  for (const m of motions) {
    const time = partTime(m, index, count);
    if (m.kind === "in" && time <= 0) pose.visible = false;
    if (m.kind === "out" && time >= 1) pose.visible = false;
    apply(pose, m.tracks, m.easing, time);
  }
  return pose;
}

/** Another preset for the same moment. */
export const changePreset = (a: Animation, kind: Animation["kind"], preset: AnimationPreset): Animation => ({
  ...createAnimation(a.nodeId, kind, preset, a.trigger), id: a.id, delay: a.delay, color: a.color,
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
  /** Whether the object is a text, which can move in parts. */
  text: boolean;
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
    items.push({ animation, tracks: tracksOf(animation, node, size), step: steps.length - 1, start, end, endless, text: node.type === "text" });
  }
  return { items, steps };
}

function valueAt({ keys }: Track, easing: Easing, time: number): number {
  const next = keys.findIndex((k) => k.at > time);
  const b = keys[next];
  const a = keys[next < 0 ? keys.length - 1 : next - 1];
  if (!a) return b?.value ?? 0;
  if (!b) return a.value;
  return a.value + (b.value - a.value) * ease(a.easing ?? easing, (time - a.at) / (b.at - a.at));
}

function apply(pose: Pose, tracks: readonly Track[], easing: Easing, time: number): void {
  for (const t of tracks) {
    const value = valueAt(t, easing, time);
    if (FACTORS.has(t.property)) pose[t.property] *= value;
    else if (INSETS.has(t.property)) pose[t.property] = Math.min(1, Math.max(pose[t.property], value));
    else pose[t.property] += value;
  }
}

/** These are too costly for every single letter. */
const TOGETHER: ReadonlySet<AnimatedProperty> = new Set(["blur", "tint", "draw", ...INSETS]);

/**
 * State of all animated objects. `starts` holds the time at which each step
 * began. Steps that are missing have not been reached yet.
 */
export function evaluate(timeline: Timeline, starts: readonly number[], now: number): Poses {
  const poses = new Map<string, Pose>();
  for (const { animation, tracks, step, start, end, endless, text } of timeline.items) {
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
    if (tracks.some((t) => t.property === "tint")) pose.color = animation.color;
    if (text && animation.unit !== "object" && hasParts(animation.preset)) {
      const { kind, easing, unit, stagger, preset } = animation;
      apply(pose, tracks.filter((t) => TOGETHER.has(t.property)), easing, time);
      pose.parts = [...pose.parts, { kind, easing, unit, stagger, time, instant: preset === "appear", tracks: tracks.filter((t) => !TOGETHER.has(t.property)) }];
    } else apply(pose, tracks, animation.easing, time);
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
