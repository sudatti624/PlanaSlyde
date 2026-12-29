import { describe, expect, it } from "vitest";
import { buildTimeline, createAnimation, evaluate, partPose, partsOfLine, splitText, toKeyframes, tracksOf } from "./animation";
import { createImage, createShape, createSlide, createText, solid } from "./factory";
import { matchNodes, mixPaint, morphAt, planMorph } from "./morph";
import type { Animation, ImageAsset, SceneNode, Slide } from "./model";

const SIZE = { width: 1920, height: 1080 };
const linear: Animation["easing"] = { type: "bezier", points: [0, 0, 1, 1] };
const slideOf = (nodes: SceneNode[], animations: Animation[] = []): Slide => ({ ...createSlide("s"), nodes, animations });

describe("texts in parts", () => {
  const text = createText("t", "Hello big world", { x: 0, y: 0, width: 800, height: 60 });
  it("splits lines without gaps", () => {
    expect(partsOfLine("Hello big world", "word").map((p) => "Hello big world".slice(p.start, p.end))).toEqual(["Hello ", "big ", "world"]);
    const family = "  a👨‍👩‍👧b!";
    expect(partsOfLine(family, "letter").map((p) => family.slice(p.start, p.end))).toEqual(["  ", "a", "👨‍👩‍👧", "b", "!"]);
    const japanese = "今日は、晴れです。";
    const words = partsOfLine(japanese, "word").map((p) => japanese.slice(p.start, p.end));
    expect(words.join("")).toBe(japanese);
    expect(words.length).toBeGreaterThan(2);
    expect(words.every((w) => !/^[、。]/.test(w))).toBe(true);
    expect(partsOfLine("   ", "letter")).toEqual([]);
  });
  it("lets one part follow the other within the duration", () => {
    const a: Animation = { ...splitText(createAnimation(text.id, "in", "fade"), "word", text.text), easing: linear, stagger: 1, duration: 900, trigger: "with" };
    const pose = evaluate(buildTimeline(slideOf([text], [a]), SIZE), [0], 450).get(text.id);
    expect(pose).toMatchObject({ visible: true, opacity: 1 });
    const parts = [0, 1, 2].map((i) => partPose(pose?.parts ?? [], i, 3));
    expect(parts.map((p) => p.visible)).toEqual([true, true, false]);
    expect(parts[0]?.opacity).toBe(1);
    expect(parts[1]?.opacity).toBeCloseTo(0.5);
    expect(evaluate(buildTimeline(slideOf([text], [a]), SIZE), [0], 900).get(text.id)?.parts).toEqual([]);
  });
  it("types letter by letter", () => {
    const a = splitText(createAnimation(text.id, "in", "appear"), "letter", "abcd");
    expect(a.duration).toBe(180);
    const motions = [{ kind: "in" as const, tracks: tracksOf(a, text, SIZE), easing: linear, unit: "letter" as const, stagger: 0.1, instant: true, time: 0.5 }];
    expect([0, 1, 2, 3].map((i) => partPose(motions, i, 4).visible)).toEqual([true, true, false, false]);
    expect(splitText(a, "object", "abcd")).toMatchObject({ unit: "object", duration: 0 });
  });
  it("moves shapes as a whole", () => {
    const shape = createShape("s", "rectangle", { x: 0, y: 0, width: 10, height: 10 });
    const a: Animation = { ...createAnimation(shape.id, "in", "fade", "with"), unit: "letter", easing: linear, duration: 100 };
    expect(evaluate(buildTimeline(slideOf([shape], [a]), SIZE), [0], 50).get(shape.id)).toMatchObject({ parts: [], opacity: 0.5 });
  });
});

describe("new kinds of motion", () => {
  const shape = createShape("s", "ellipse", { x: 0, y: 0, width: 100, height: 100 });
  const at = (a: Animation, time: number, node: SceneNode = shape) => evaluate(buildTimeline(slideOf([node], [{ ...a, trigger: "with", easing: linear, duration: 1000 }]), SIZE), [0], time).get(node.id);
  it("draws, recolors and blurs", () => {
    expect(at(createAnimation(shape.id, "in", "draw"), 250)).toMatchObject({ draw: 0.25 });
    expect(at(createAnimation(shape.id, "out", "draw"), 250)).toMatchObject({ draw: 0.75 });
    expect(at({ ...createAnimation(shape.id, "emphasis", "tint"), color: "#00FF00" }, 5000)).toMatchObject({ tint: 1, color: "#00FF00" });
    expect(at(createAnimation(shape.id, "in", "blur"), 500)).toMatchObject({ blur: 20, opacity: 0.5 });
    const text = createText("t", "x", { x: 0, y: 0, width: 10, height: 10 });
    expect(at(createAnimation(text.id, "in", "draw"), 250, text)).toMatchObject({ draw: 1, insetRight: 0.75 });
  });
  it("gives every key a curve of its own", () => {
    const a = toKeyframes(createAnimation(shape.id, "emphasis", "travel"), shape, SIZE);
    a.tracks = [{ property: "x", keys: [{ at: 0, value: 0, easing: { type: "steps", count: 1 } }, { at: 0.5, value: 100 }, { at: 1, value: 200 }] }];
    expect([at(a, 400)?.x, at(a, 750)?.x]).toEqual([0, 150]);
  });
});

describe("morphing", () => {
  const box = createShape("Box", "rectangle", { x: 0, y: 0, width: 100, height: 100 });
  const text = createText("Title", "Hello", { x: 0, y: 0, width: 200, height: 48 });
  const picture = (name: string) => createImage({ id: "a".repeat(64), mime: "image/png", name, byteLength: 1, width: 10, height: 10 } as ImageAsset, { x: 0, y: 0, width: 10, height: 10 });
  const copy = <T extends SceneNode>(n: T, change: Partial<T> = {}): T => ({ ...n, id: crypto.randomUUID(), ...change });
  it("finds the same objects", () => {
    const [a, b] = [copy(box), copy(text, { text: "Other" })];
    expect(matchNodes([box, text], [b, a]).map((p) => [p.from.name, p.to.id])).toEqual([["Title", b.id], ["Box", a.id]]);
    // The words say more than the names.
    const texts = [copy(text, { name: "1", text: "one" }), copy(text, { name: "2", text: "two" })];
    const swapped = [copy(text, { name: "1", text: "two" }), copy(text, { name: "2", text: "one" })];
    expect(matchNodes(texts, swapped).map((p) => p.from.id)).toEqual([texts[1]?.id, texts[0]?.id]);
    expect(matchNodes([picture("x")], [picture("y")])).toHaveLength(1);
    expect(matchNodes([box], [text])).toEqual([]);
  });
  it("moves, turns and recolors", () => {
    const plan = planMorph(slideOf([{ ...box, rotation: 350, fill: solid("#000000") }]), slideOf([copy(box, { x: 100, width: 300, rotation: 10, fill: solid("#FFFFFF") })]));
    expect(morphAt(plan, 0.5).slide.nodes).toMatchObject([{ x: 50, width: 200, rotation: 360, fill: { color: "#808080" } }]);
    expect(morphAt(plan, 1).slide.nodes[0]).toMatchObject({ x: 100, width: 300, fill: { color: "#FFFFFF" } });
  });
  it("scales the same text and fades between different ones", () => {
    const large = copy(text, { x: 400, width: 400, height: 96, style: { ...text.style, fontSize: text.style.fontSize * 2 } });
    const same = morphAt(planMorph(slideOf([text]), slideOf([large])), 0);
    expect(same.slide.nodes).toHaveLength(1);
    // At the beginning, the new text looks like the old one.
    expect(same.poses.get(large.id)).toMatchObject({ scale: expect.closeTo(0.5) as number, x: 100 - 600, opacity: 1 });
    const other = morphAt(planMorph(slideOf([text]), slideOf([copy(large, { text: "Bye" })])), 0.25);
    expect(other.slide.nodes).toHaveLength(2);
    expect([...other.poses.values()].map((p) => p.opacity)).toEqual([0.75, 0.25]);
  });
  it("lets the rest go and come, and leaves out what is hidden", () => {
    const [old, next] = [slideOf([text, { ...box, visible: false }]), slideOf([copy(box)])];
    const opacities = (t: number) => morphAt(planMorph(old, next), t).slide.nodes.map((n) => morphAt(planMorph(old, next), t).poses.get(n.id)?.opacity);
    expect([opacities(0), opacities(0.25), opacities(1)]).toEqual([[1, 0], [0.5, 0], [0, 1]]);
  });
  it("mixes a color into a gradient", () => {
    const gradient = { type: "linear" as const, angle: 90, opacity: 1, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#FFFFFF" }] };
    expect(mixPaint(solid("#000000"), gradient, 0.5)).toEqual({ ...gradient, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#808080" }] });
  });
});
