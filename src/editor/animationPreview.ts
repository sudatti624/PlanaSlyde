/** Plays and scrubs the animations of the current slide on the editing canvas. Runs outside of React. */
import { createStore } from "zustand/vanilla";
import { buildTimeline, evaluateAt, totalDuration, type Poses, type Timeline } from "@/engine/animation";
import type { PlanaDocument, Slide } from "@/engine/model";
import { currentDocument, documentStore } from "./documentStore";
import { currentSlide, editorStore } from "./editorStore";

interface PreviewState {
  /** Null while the canvas shows the design. */
  poses: Poses | null;
  /** Milliseconds on the time ruler. */
  time: number;
  playing: boolean;
}

const HOLD = 500;
const IDLE: PreviewState = { poses: null, time: 0, playing: false };
export const animationPreview = createStore<PreviewState>()(() => IDLE);

let frame = 0;
let cache: { slide: Slide; size: PlanaDocument["slideSize"]; timeline: Timeline } | null = null;

export function timelineOf(slide: Slide, size: PlanaDocument["slideSize"]): Timeline {
  if (cache?.slide !== slide || cache.size !== size) cache = { slide, size, timeline: buildTimeline(slide, size) };
  return cache.timeline;
}

function currentTimeline(): Timeline | null {
  const doc = currentDocument(documentStore.getState());
  const slide = currentSlide();
  return doc && slide ? timelineOf(slide, doc.slideSize) : null;
}

export function stopAnimationPreview(): void {
  cancelAnimationFrame(frame);
  if (animationPreview.getState().poses) animationPreview.setState(IDLE);
}

export function scrubAnimations(time: number): void {
  const timeline = currentTimeline();
  if (!timeline) return;
  cancelAnimationFrame(frame);
  animationPreview.setState({ poses: evaluateAt(timeline, time), time, playing: false });
}

export function playAnimations(from = 0): void {
  const timeline = currentTimeline();
  if (!timeline || timeline.items.length === 0) return;
  cancelAnimationFrame(frame);
  editorStore.setState({ editing: null });
  const end = totalDuration(timeline);
  let start: number | null = null;
  const step = (now: number) => {
    start ??= now - from;
    const time = now - start;
    if (time > end + HOLD) return stopAnimationPreview();
    animationPreview.setState({ poses: evaluateAt(timeline, time), time: Math.min(time, end), playing: true });
    frame = requestAnimationFrame(step);
  };
  step(performance.now());
}

// The preview belongs to one slide. A change of the document ends it, except while scrubbing.
editorStore.subscribe((s, before) => {
  if (s.slideId !== before.slideId || s.view !== before.view || s.screen !== before.screen || s.presenting || s.editing) stopAnimationPreview();
});
documentStore.subscribe((s, before) => {
  const { poses, playing, time } = animationPreview.getState();
  if (!poses || currentDocument(s) === currentDocument(before)) return;
  if (playing) stopAnimationPreview();
  else scrubAnimations(time);
});
