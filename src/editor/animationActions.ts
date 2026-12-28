/** User actions for animations. */
import * as animation from "@/engine/animation";
import { updateSlide } from "@/engine/commands";
import type { Animation, AnimationPreset } from "@/engine/model";
import { playAnimations, stopAnimationPreview, timelineOf } from "./animationPreview";
import { applyChange, currentDocument, documentStore } from "./documentStore";
import { currentSlide, editorStore, selectAnimation, selectedNodes } from "./editorStore";

const changeAnimations = (change: (list: Animation[]) => Animation[], mergeKey: string | null = null) =>
  applyChange("hAnimation", (doc) => updateSlide(doc, editorStore.getState().slideId ?? "", (s) => ({ ...s, animations: change(s.animations) })), mergeKey);

/** Plays from the beginning of the step in which an animation runs. */
export function playAnimation(id: string): void {
  const doc = currentDocument(documentStore.getState());
  const slide = currentSlide();
  if (!doc || !slide) return;
  const timeline = timelineOf(slide, doc.slideSize);
  const item = timeline.items.find((i) => i.animation.id === id);
  if (item) playAnimations(animation.stepOffsets(timeline)[item.step]);
}

/** Every selected object gets the animation. All of them start together. */
export function addAnimation(kind: Animation["kind"], preset: AnimationPreset): void {
  const added = selectedNodes().map((n, i) => animation.createAnimation(n.id, kind, preset, i === 0 ? "click" : "with"));
  const [first] = added;
  if (!first) return;
  changeAnimations((list) => [...list, ...added]);
  if (added.length === 1) selectAnimation(first);
  playAnimation(first.id);
}

export function updateAnimation(id: string, change: Partial<Animation>, mergeKey: string | null = null): void {
  changeAnimations((list) => list.map((a) => (a.id === id ? { ...a, ...change } : a)), mergeKey && `${mergeKey}:${id}`);
}

export function setPreset(a: Animation, kind: Animation["kind"], preset: AnimationPreset): void {
  updateAnimation(a.id, animation.changePreset(a, kind, preset));
  playAnimation(a.id);
}

export function removeAnimation(id: string): void {
  stopAnimationPreview();
  changeAnimations((list) => list.filter((a) => a.id !== id));
}

export function moveAnimation(id: string, step: 1 | -1): void {
  changeAnimations((list) => {
    const from = list.findIndex((a) => a.id === id);
    const to = from + step;
    const item = list[from];
    return item && to >= 0 && to < list.length ? list.toSpliced(from, 1).toSpliced(to, 0, item) : list;
  });
}

export function expandToKeyframes(id: string): void {
  const doc = currentDocument(documentStore.getState());
  const slide = currentSlide();
  const a = slide?.animations.find((x) => x.id === id);
  const node = slide?.nodes.find((n) => n.id === a?.nodeId);
  if (doc && a && node) updateAnimation(id, animation.toKeyframes(a, node, doc.slideSize));
}
