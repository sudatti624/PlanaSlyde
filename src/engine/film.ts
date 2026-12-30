/** The whole presentation on one line of time, with nobody there to click. For video files. */
import { buildTimeline, evaluate, type Poses, type Timeline } from "./animation";
import { defaultEdge, defaultRoute } from "./flow";
import { slideRect } from "./flowGeometry";
import { isMediaAsset, isMediaNode } from "./media";
import type { AudioNode, FlowEdge, PlanaDocument, VideoNode } from "./model";
import { evaluateTransition, type TransitionFrame } from "./transition";

/** Sound does not stop within one moment. */
const FADE = 600;

/** Something that plays from `start` to `stop`. The slide shows its last picture until `gone`. */
export interface Cue {
  node: VideoNode | AudioNode;
  slideId: string;
  start: number;
  stop: number;
  gone: number;
  /** The sound becomes silent between these two. */
  fade: { from: number; to: number } | null;
  /** The part of the file, in milliseconds. */
  from: number;
  length: number;
}

interface Scene { slideId: string; start: number; end: number; starts: number[]; timeline: Timeline; /** Leads to the next scene. */ edge: FlowEdge | null; /** Where the next one begins. */ next: number }
export interface Film { doc: PlanaDocument; duration: number; scenes: Scene[]; cues: Cue[] }

export interface FilmOptions {
  /** Milliseconds between the end of something and the next click. */
  pause: number;
  /** Null for the whole way through the presentation. */
  slideId: string | null;
}

/** When an object comes and goes, in milliseconds from the start of the film. */
function presence(timeline: Timeline, starts: readonly number[], nodeId: string, from: number): { start: number; end: number }[] {
  const own = timeline.items.filter((i) => i.animation.nodeId === nodeId && i.animation.kind !== "emphasis");
  const spans: { start: number; end: number }[] = [];
  let start = own[0]?.animation.kind === "in" ? null : from;
  for (const i of own) {
    const begin = starts[i.step];
    if (begin === undefined) break;
    if (i.animation.kind === "in") start ??= begin + i.start;
    else if (start !== null) {
      spans.push({ start, end: begin + i.end });
      start = null;
    }
  }
  if (start !== null) spans.push({ start, end: Infinity });
  return spans;
}

export function planFilm(doc: PlanaDocument, { pause, slideId }: FilmOptions): Film {
  const route = slideId === null ? defaultRoute(doc.flow) : [slideId];
  const scenes: Scene[] = [];
  const cues: Cue[] = [];
  let time = 0;
  route.forEach((id, index) => {
    const slide = doc.slides[id];
    if (!slide) return;
    const timeline = buildTimeline(slide, doc.slideSize);
    const start = time;
    const starts: number[] = [];
    const own: Cue[] = [];
    const media = slide.nodes.flatMap((node) => {
      const info = node.visible && isMediaNode(node) ? doc.assets[node.assetId] : undefined;
      if (!info || !isMediaAsset(info) || !isMediaNode(node)) return [];
      const { from, to } = node.playback;
      const length = Math.max(0, (to ?? info.duration) - from);
      // Files can contain anything. Repeating less than that would never come to an end.
      return length >= 1 ? [{ node, from, length }] : [];
    });
    const add = (m: (typeof media)[number], begin: number, gone: number) =>
      own.push({ ...m, slideId: id, start: begin, stop: m.node.playback.loop ? gone : Math.min(gone, begin + m.length), gone, fade: null });
    const waits = ({ node }: { node: VideoNode | AudioNode }) => !node.playback.loop && !(node.type === "audio" && node.across);

    for (const step of timeline.steps) {
      starts.push(time);
      let end = time + step.duration;
      for (const m of media) {
        if (m.node.playback.start !== "auto" || !waits(m)) continue;
        // What has begun is seen to its end before anybody clicks.
        for (const span of presence(timeline, starts, m.node.id, start)) if (span.start >= time && span.end === Infinity) end = Math.max(end, span.start + m.length);
      }
      time = end + pause;
    }
    for (const m of media) if (m.node.playback.start === "auto") for (const span of presence(timeline, starts, m.node.id, start)) add(m, span.start, span.end);
    // The others start one after the other, as with the key for playing.
    for (const m of media) {
      if (m.node.playback.start === "auto" || presence(timeline, starts, m.node.id, start).at(-1)?.end !== Infinity) continue;
      add(m, time, Infinity);
      time += (m.node.type === "audio" && m.node.across ? 0 : m.length) + pause;
    }

    const following = route[index + 1];
    const edge = following ? (defaultEdge(doc.flow, id) ?? null) : null;
    const end = time;
    if (edge && edge.transition.type !== "none") time += edge.transition.duration;
    scenes.push({ slideId: id, start, end, starts, timeline, edge, next: time });
    for (const cue of own) {
      const across = cue.node.type === "audio" && cue.node.across;
      if (across && !cue.node.playback.loop && cue.gone === Infinity) cue.stop = cue.start + cue.length;
      if (!across && cue.gone > end) {
        cue.gone = time;
        if (cue.stop > end) cue.fade = { from: end, to: end + Math.min(FADE, time - end) };
        cue.stop = Math.min(cue.stop, time);
      }
      cues.push(cue);
    }
  });
  for (const cue of cues) {
    if (cue.stop > time) {
      cue.stop = time;
      cue.fade ??= { from: Math.max(cue.start, time - FADE), to: time };
    }
    cue.gone = Math.min(cue.gone, time);
  }
  return { doc, duration: time, scenes, cues: cues.filter((c) => c.stop > c.start) };
}

export interface FilmFrame { current: string; poses: Map<string, Poses>; transition: { from: string; to: string; frame: TransitionFrame } | null }

export function filmFrame(film: Film, time: number, transparent: boolean): FilmFrame | null {
  const { doc, scenes } = film;
  const scene = scenes.find((s) => time < s.next) ?? scenes.at(-1);
  if (!scene) return null;
  const { slideId: from, edge, end, next, timeline, starts } = scene;
  const poses = new Map([[from, evaluate(timeline, starts.filter((s, i) => i === 0 || s <= time), time)]]);
  if (!edge || time < end || next <= end) return { current: from, poses, transition: null };
  const { to } = edge;
  const incoming = scenes.find((s) => s.slideId === to);
  if (incoming) poses.set(to, evaluate(incoming.timeline, [], 0));
  return { current: from, poses, transition: { from, to, frame: evaluateTransition(edge.transition, slideRect(doc, from), slideRect(doc, to), (time - end) / (next - end), transparent) } };
}

/** Place in the file, in milliseconds, or null while nothing of it is to be seen. */
export function sourceTime(cue: Cue, time: number): number | null {
  if (time < cue.start || time >= cue.gone) return null;
  const passed = Math.min(time, cue.stop) - cue.start;
  if (cue.node.playback.loop) return cue.from + (passed % cue.length);
  // At the very end there is no picture any more.
  return cue.from + Math.min(passed, cue.length - 1);
}

export function loudness(cue: Cue, time: number): number {
  if (time < cue.start || time >= cue.stop) return 0;
  const { fade, node: { playback: { volume } } } = cue;
  if (!fade || time <= fade.from) return volume;
  return time >= fade.to ? 0 : volume * (1 - (time - fade.from) / (fade.to - fade.from));
}

/**
 * Adds a part of a sound to `out`, whose first value belongs to `time`. `sound` begins at `soundTime` of the
 * file. Everything in seconds. Between two values, a curve through four of them is used.
 */
export function mixSound(out: readonly Float32Array[], rate: number, time: number, sound: readonly Float32Array[], soundRate: number, soundTime: number, source: number, gain: (time: number) => number): void {
  const [left, right] = [sound[0], sound[1] ?? sound[0]];
  if (!left || !right) return;
  const length = out[0]?.length ?? 0;
  const step = soundRate / rate;
  const first = (source - soundTime) * soundRate;
  const even = Math.abs(step - 1) < 1e-9;
  let volume = gain(time);
  for (let i = 0; i < length; i++) {
    if (i % 64 === 0) volume = gain(time + i / rate);
    if (volume === 0) continue;
    const at = even ? Math.round(first) + i : first + i * step;
    const k = Math.floor(at);
    const t = at - k;
    out.forEach((channel, c) => {
      const s = c === 0 ? left : right;
      const b = s[k] ?? 0;
      let value = b;
      if (t > 0) {
        const [a, d, e] = [s[k - 1] ?? b, s[k + 1] ?? 0, s[k + 2] ?? 0];
        value = b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
      }
      channel[i] = (channel[i] ?? 0) + value * volume;
    });
  }
}
