import { describe, expect, it } from "vitest";
import { buildTimeline, changePreset, createAnimation, evaluate, evaluateAt, isMoving, presetsOf, stepOffsets, toKeyframes, totalDuration, type Pose } from "./animation";
import { addNodes, cloneSlide, removeNodes, updateSlide } from "./commands";
import { ease } from "./easing";
import { createDocument, createShape } from "./factory";
import { ANIMATION_KINDS, animationSchema, type Animation, type Easing } from "./model";
import { deserializeDocument, DocumentFormatError, serializeDocument } from "./serialize";

const size = { width: 1920, height: 1080 };
const a = createShape("a", "rectangle", { x: 100, y: 200, width: 300, height: 100 });
const b = createShape("b", "ellipse", { x: 800, y: 200, width: 300, height: 100 });
const linear: Easing = { type: "bezier", points: [0, 0, 1, 1] };

function make(...animations: Animation[]) {
  const doc = createDocument("t", "1");
  const id = doc.slideOrder[0] ?? "";
  const next = updateSlide(addNodes(doc, id, [a, b]), id, (s) => ({ ...s, animations }));
  const slide = next.slides[id];
  if (!slide) throw new Error();
  return { doc: next, id, slide, timeline: buildTimeline(slide, size) };
}
const animation = (kind: Animation["kind"], preset: Animation["preset"], change: Partial<Animation> = {}, node = a): Animation => ({
  ...createAnimation(node.id, kind, preset), duration: 1000, easing: linear, ...change,
});

describe("easing", () => {
  const all: Easing[] = [linear, { type: "spring", bounce: 0 }, { type: "spring", bounce: 0.5 }, { type: "spring", bounce: 1 }, { type: "bounce" }, { type: "steps", count: 4 }];
  it.each(all)("starts at 0 and ends at 1 without a jump: $type", (easing) => {
    expect(ease(easing, 0)).toBe(0);
    expect(ease(easing, 1)).toBe(1);
    expect(ease(easing, 1e-6)).toBeCloseTo(0, 3);
    if (easing.type !== "steps") expect(ease(easing, 1 - 1e-6)).toBeCloseTo(1, 2);
  });
  it("overshoots only with a bouncing spring", () => {
    const peak = (bounce: number) => Math.max(...Array.from({ length: 200 }, (_, i) => ease({ type: "spring", bounce }, i / 200)));
    expect(peak(0)).toBeLessThanOrEqual(1);
    expect(peak(0.5)).toBeGreaterThan(1.1);
    expect(ease({ type: "steps", count: 4 }, 0.6)).toBe(0.5);
  });
});

describe("timeline", () => {
  it("arranges clicks, simultaneous and following animations", () => {
    const { timeline } = make(
      animation("in", "fade", { trigger: "after", delay: 100 }),
      animation("in", "fade", { trigger: "click", duration: 2000 }, b),
      animation("emphasis", "pulse", { trigger: "with", delay: 500 }),
      animation("emphasis", "pulse", { trigger: "after", repeat: 3 }),
    );
    expect(timeline.items.map((i) => [i.step, i.start, i.end])).toEqual([[0, 100, 1100], [1, 0, 2000], [1, 500, 1500], [1, 2000, 5000]]);
    expect(stepOffsets(timeline)).toEqual([0, 1100]);
    expect(totalDuration(timeline)).toBe(6100);
  });
  it("hides objects before they enter and after they have left", () => {
    const { timeline } = make(animation("in", "fade"), animation("out", "fade"));
    const at = (starts: number[], now: number) => evaluate(timeline, starts, now).get(a.id) as Pose;
    expect(at([0], 9999).visible).toBe(false);
    expect(at([0, 0], 500)).toMatchObject({ visible: true, opacity: 0.5 });
    expect(at([0, 0], 5000)).toMatchObject({ visible: true, opacity: 1 });
    expect(at([0, 0, 5000], 5250)).toMatchObject({ visible: true, opacity: 0.75 });
    expect(at([0, 0, 5000], 6000).visible).toBe(false);
  });
  it("shows an object from the beginning when it only leaves", () => {
    const { timeline } = make(animation("out", "fly", { direction: "right" }));
    expect(evaluate(timeline, [0], 0).get(a.id)).toMatchObject({ visible: true, x: 0 });
    const end = evaluate(timeline, [0, 0], 999.999).get(a.id) as Pose;
    expect(a.x + end.x).toBeGreaterThanOrEqual(size.width);
  });
  it("lets it come back after it has left", () => {
    const { timeline } = make(animation("out", "zoom"), animation("in", "zoom", { trigger: "after" }));
    expect(evaluate(timeline, [0, 0], 3000).get(a.id)).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, insetLeft: 0, insetRight: 0, insetTop: 0, insetBottom: 0, visible: true });
  });
  it("combines animations and keeps what an emphasis leaves behind", () => {
    const { timeline } = make(animation("emphasis", "travel"), animation("emphasis", "grow", { trigger: "with" }), animation("emphasis", "travel", { trigger: "after" }));
    const pose = evaluate(timeline, [0, 0], 5000).get(a.id) as Pose;
    expect(pose.x).toBeCloseTo(768);
    expect(pose.scale).toBeCloseTo(1.25);
  });
  it("repeats without an end across later steps", () => {
    const { timeline } = make(animation("emphasis", "float", { trigger: "after", repeat: 0 }), animation("in", "fade", {}, b));
    const y = (now: number) => evaluate(timeline, [0, 2000], now).get(a.id)?.y;
    expect(y(500)).toBeCloseTo(-24);
    expect(y(77_500)).toBeCloseTo(-24);
    expect(isMoving(timeline, [0], 1e6)).toBe(true);
    expect(totalDuration(timeline)).toBe(2000);
  });
  it("gives the same state for a time, whatever was asked before", () => {
    const { timeline } = make(animation("in", "spin", { easing: { type: "spring", bounce: 0.6 } }));
    const direct = evaluateAt(timeline, 370).get(a.id);
    for (let t = 0; t < 370; t += 7) evaluateAt(timeline, t);
    expect(evaluateAt(timeline, 370).get(a.id)).toEqual(direct);
    expect(isMoving(timeline, [0, 0], 999)).toBe(true);
    expect(isMoving(timeline, [0, 0], 1000)).toBe(false);
  });
  it("wipes in and out in the direction of the movement", () => {
    const pose = (kind: "in" | "out") => evaluateAt(make(animation(kind, "wipe", { direction: "right" })).timeline, 250).get(a.id);
    expect(pose("in")).toMatchObject({ insetRight: 0.75, insetLeft: 0 });
    expect(pose("out")).toMatchObject({ insetLeft: 0.25, insetRight: 0 });
  });
});

describe("presets", () => {
  const all = ANIMATION_KINDS.flatMap((kind) => presetsOf(kind).map((preset) => [kind, preset] as const));
  it.each(all)("%s %s is valid and looks the same as keyframes", (kind, preset) => {
    const original = { ...createAnimation(a.id, kind, preset), amount: 0.8 };
    expect(animationSchema.safeParse(original).success).toBe(true);
    const expanded = toKeyframes(original, a, size);
    expect(animationSchema.safeParse(expanded).success).toBe(true);
    for (const t of [0, 130, 410, 5000]) expect(evaluateAt(make(expanded).timeline, t)).toEqual(evaluateAt(make(original).timeline, t));
  });
  it.each(all.filter(([kind]) => kind === "in"))("%s %s ends at the design", (kind, preset) => {
    const { timeline } = make(createAnimation(a.id, kind, preset));
    const { visible, ...pose } = evaluateAt(timeline, totalDuration(timeline) - 1e-6).get(a.id) as Pose;
    if (preset !== "appear") expect(visible).toBe(true);
    for (const [key, value] of Object.entries(pose)) expect(value).toBeCloseTo(key === "scale" || key === "opacity" ? 1 : 0, 0);
  });
  it("keeps the moment when the preset changes", () => {
    const original = animation("in", "fade", { trigger: "after", delay: 300 });
    expect(changePreset(original, "out", "fly")).toMatchObject({ id: original.id, trigger: "after", delay: 300, kind: "out", preset: "fly" });
  });
});

describe("animations in the document", () => {
  it("follow their objects", () => {
    const { doc, id, slide } = make(animation("in", "fade"), animation("in", "fade", {}, b));
    expect(removeNodes(doc, id, [a.id]).slides[id]?.animations.map((x) => x.nodeId)).toEqual([b.id]);
    const copy = cloneSlide(slide, "copy");
    expect(copy.animations.map((x) => x.nodeId)).toEqual(copy.nodes.map((n) => n.id));
    expect(copy.animations[0]?.id).not.toBe(slide.animations[0]?.id);
  });
  it("are saved and checked", () => {
    const { doc, id, slide } = make(animation("in", "fade"));
    const files = serializeDocument(doc, () => undefined);
    expect(deserializeDocument(files).doc).toEqual(doc);
    files.set(`slides/${id}.json`, new TextEncoder().encode(JSON.stringify({ ...slide, nodes: [b] })));
    expect(() => deserializeDocument(files)).toThrow(DocumentFormatError);
  });
});
