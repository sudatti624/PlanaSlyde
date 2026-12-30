import { describe, expect, it } from "vitest";
import { addNodes, cloneNodes, cloneSlide, insertSlide, removeNodes, removeSlide, updateNodes, updateSlide } from "./commands";
import { createComponent, instancesOn, lockedElsewhere, placeComponent, removeComponent, resetInstance, ungroup, updateComponent } from "./components";
import { createDocument, createShape, createSlide, createText, solid } from "./factory";
import { groupNodes } from "./groups";
import { rotateFrame } from "./transform";
import { addMaster, applyMaster, composeDocument, composeSlide, removeMaster } from "./masters";
import type { PlanaDocument, SceneNode, Slide, Stack } from "./model";
import { copyStacks, suggestStack, withStack } from "./stack";
import { deserializeDocument, serializeDocument } from "./serialize";

const box = (name: string, x: number, y: number, width = 100, height = 100) => createShape(name, "rectangle", { x, y, width, height });
const first = (doc: PlanaDocument): Slide => doc.slides[doc.slideOrder[0] ?? ""] as Slide;
const at = (doc: PlanaDocument, name: string): SceneNode => first(doc).nodes.find((n) => n.name === name) as SceneNode;
const place = (doc: PlanaDocument, ...names: string[]) => names.map((n) => [at(doc, n).x, at(doc, n).y].map(Math.round));

function stacked(nodes: SceneNode[], change: Partial<Stack> = {}): PlanaDocument {
  let doc = createDocument("d", "s");
  const id = first(doc).id;
  doc = groupNodes(addNodes(doc, id, nodes), id, nodes.map((n) => n.id));
  const group = first(doc).nodes[0]?.groups[0] ?? "";
  return updateSlide(doc, id, (s) => withStack(s, group, { ...suggestStack(s.nodes, group), ...change }));
}
const move = (doc: PlanaDocument, name: string, x: number, y: number) => updateNodes(doc, first(doc).id, [at(doc, name).id], (n) => ({ ...n, x, y }));

describe("automatic layout", () => {
  const row = () => stacked([box("a", 100, 100), box("b", 230, 120), box("c", 360, 90, 100, 200)]);
  it("lines objects up with the gap they have", () => {
    const doc = row();
    expect(first(doc).stacks).toMatchObject([{ direction: "row", gap: 30, align: "center", backdrop: false }]);
    expect(place(doc, "a", "b", "c")).toEqual([[100, 140], [230, 140], [360, 90]]);
  });
  it("makes room when something grows, goes or is hidden", () => {
    let doc = row();
    doc = updateNodes(doc, first(doc).id, [at(doc, "a").id], (n) => ({ ...n, width: 400 }));
    expect(place(doc, "a", "b", "c")).toEqual([[100, 140], [530, 140], [660, 90]]);
    expect(place(updateNodes(doc, first(doc).id, [at(doc, "b").id], (n) => ({ ...n, visible: false })), "c")).toEqual([[530, 90]]);
    doc = removeNodes(doc, first(doc).id, [at(doc, "a").id]);
    expect(place(doc, "b", "c")).toEqual([[100, 140], [230, 90]]);
    // One object is no group, and so no stack.
    doc = removeNodes(doc, first(doc).id, [at(doc, "b").id]);
    expect(first(doc).stacks).toEqual([]);
  });
  it("changes the order when a member is dragged past another", () => {
    const doc = row();
    expect(place(move(doc, "a", 260, 300), "a", "b", "c")).toEqual([[230, 140], [100, 140], [360, 90]]);
    expect(place(move(doc, "a", 130, 300), "a", "b", "c")).toEqual([[100, 140], [230, 140], [360, 90]]);
    expect(place(move(doc, "c", 0, 0), "c", "a", "b")).toEqual([[100, 90], [230, 140], [360, 140]]);
  });
  it("follows when everything is moved or turned", () => {
    const doc = row();
    const ids = first(doc).nodes.map((n) => n.id);
    expect(place(updateNodes(doc, first(doc).id, ids, (n) => ({ ...n, x: n.x + 500, y: n.y - 50 })), "a", "b", "c")).toEqual([[600, 90], [730, 90], [860, 40]]);
    const turned = updateNodes(doc, first(doc).id, ids, (n) => ({ ...n, rotation: 90, x: -n.y, y: n.x }));
    expect(updateNodes(turned, first(doc).id, ids, (n) => ({ ...n }))).toEqual(turned);
  });
  it("fits the object behind to its content", () => {
    let doc = stacked([box("card", 0, 0, 400, 400), box("a", 40, 40, 200, 50), box("b", 40, 110, 100, 50)], { align: "start" });
    expect(first(doc).stacks).toMatchObject([{ direction: "column", gap: 20, backdrop: true, padding: 40 }]);
    expect(at(doc, "card")).toMatchObject({ x: 0, y: 0, width: 280, height: 200 });
    doc = updateNodes(doc, first(doc).id, [at(doc, "a").id], (n) => ({ ...n, height: 150 }));
    expect(at(doc, "card")).toMatchObject({ height: 300 });
    expect(place(move(doc, "card", 100, 0), "a", "b")).toEqual([[140, 40], [140, 210]]);
  });
  it("arranges stacks inside of stacks", () => {
    let doc = stacked([box("a", 0, 0), box("b", 0, 120)]);
    const outside = box("c", 0, 400);
    const id = first(doc).id;
    doc = addNodes(doc, id, [outside]);
    doc = groupNodes(doc, id, first(doc).nodes.map((n) => n.id));
    const outer = at(doc, "c").groups[0] ?? "";
    doc = updateSlide(doc, id, (s) => withStack(s, outer, { ...suggestStack(s.nodes, outer), gap: 50 }));
    doc = updateNodes(doc, id, [at(doc, "a").id], (n) => ({ ...n, height: 200 }));
    expect(place(doc, "a", "b", "c")).toEqual([[0, 0], [0, 220], [0, 370]]);
  });
  it("is copied with its objects", () => {
    const slide = first(row());
    const copy = cloneSlide(slide, "x");
    expect(copy.stacks).toEqual([{ ...slide.stacks[0], group: copy.nodes[0]?.groups[0] }]);
    // A copy of one member joins the group instead.
    expect(copyStacks(slide.stacks, slide.nodes.slice(0, 1), cloneNodes(slide.nodes.slice(0, 1), 0, slide.nodes))).toEqual([]);
  });
});

describe("masters", () => {
  const make = () => {
    let doc = createDocument("題名", "1");
    doc = insertSlide(doc, createSlide("2"), doc.slideOrder[0] ?? null);
    const master = { ...createSlide("m"), background: solid("#123456"), nodes: [createText("n", "{page} / {pages} {title}", { x: 0, y: 0, width: 100, height: 40 })] };
    return { master, doc: applyMaster(addMaster(doc, master), doc.slideOrder, master.id) };
  };
  it("lie below the slides and fill in their fields", () => {
    const { doc, master } = make();
    const own = box("own", 0, 0);
    const shown = composeDocument(addNodes(doc, doc.slideOrder[1] ?? "", [own]));
    const slide = shown.slides[doc.slideOrder[1] ?? ""];
    expect(slide?.nodes).toMatchObject([{ text: "2 / 2 題名" }, { name: "own" }]);
    expect(slide?.background).toEqual(master.background);
    expect(shown.slides[doc.slideOrder[0] ?? ""]?.nodes).toMatchObject([{ text: "1 / 2 題名" }]);
  });
  it("give the same picture as long as nothing has changed", () => {
    const { doc } = make();
    expect(composeSlide({ ...doc }, first(doc))).toBe(composeSlide(doc, first(doc)));
    expect(composeDocument(doc)).toBe(composeDocument(doc));
    expect(composeSlide({ ...doc, title: "x" }, first(doc))).not.toBe(composeSlide(doc, first(doc)));
  });
  it("can be removed, but not like a slide", () => {
    const { doc, master } = make();
    expect(removeSlide(doc, master.id)).toBe(doc);
    const without = removeMaster(doc, master.id);
    expect([without.masters, Object.keys(without.slides).length, first(without).masterId]).toEqual([[], 2, null]);
  });
  it("are saved", () => {
    const { doc } = make();
    const files = serializeDocument(doc, () => undefined);
    expect(deserializeDocument(files).doc).toEqual(doc);
    expect(() => deserializeDocument(serializeDocument({ ...doc, masters: [] }, () => undefined))).toThrow("Unknown master");
  });
});

describe("components", () => {
  const make = () => {
    let doc = createDocument("d", "s");
    const id = first(doc).id;
    const label = createText("label", "Text", { x: 20, y: 20, width: 100, height: 40 });
    doc = addNodes(doc, id, [box("card", 0, 0, 200, 100), label]);
    doc = groupNodes(doc, id, first(doc).nodes.map((n) => n.id));
    doc = createComponent(doc, id, first(doc).nodes.map((n) => n.id), "Card");
    const [component] = Object.values(doc.components);
    if (!component) throw new Error("no component");
    const use = placeComponent(component, { x: 600, y: 350 });
    doc = addNodes(doc, id, use.nodes, use.stacks);
    return { doc, id, component, main: first(doc).nodes.slice(0, 2).map((n) => n.id), copy: use.nodes.map((n) => n.id) };
  };
  const byId = (doc: PlanaDocument, id: string | undefined) => first(doc).nodes.find((n) => n.id === id);
  it("can be placed", () => {
    const { doc, copy, component } = make();
    expect(instancesOn(doc, first(doc))).toMatchObject([{ component: component.id }, { component: component.id }]);
    expect(byId(doc, copy[0])).toMatchObject({ x: 500, y: 300 });
    expect(byId(doc, copy[1])).toMatchObject({ x: 520, y: 320 });
  });
  it("tell which locked objects an update would change", () => {
    const { doc, id, main, copy } = make();
    const lock = (node: string | undefined) => updateNodes(doc, id, [node ?? ""], (n) => ({ ...n, locked: true }));
    expect(lockedElsewhere(doc, id, main)).toBeNull();
    expect(lockedElsewhere(lock(copy[1]), id, main)?.id).toBe(copy[1]);
    // The use itself stays as it is.
    expect(lockedElsewhere(lock(main[0]), id, main)).toBeNull();
  });
  it("change everywhere, but keep what is special", () => {
    const made = make();
    const { id, main, copy } = made;
    let { doc } = made;
    doc = updateNodes(doc, id, [copy[1] ?? ""], (n) => (n.type === "text" ? { ...n, text: "Mine", style: { ...n.style, color: "#FF0000" } } : n));
    doc = updateNodes(doc, id, main, (n) => (n.type === "text" ? { ...n, x: 60, style: { ...n.style, color: "#00FF00", fontSize: 99 } } : n.type === "shape" ? { ...n, fill: solid("#ABCDEF"), width: 300 } : n));
    doc = addNodes(doc, id, [{ ...box("new", 250, 50, 10, 10), groups: byId(doc, main[0])?.groups ?? [] }]);
    doc = updateComponent(doc, id, main);
    expect(first(doc).nodes).toHaveLength(6);
    expect(byId(doc, copy[1])).toMatchObject({ x: 560, text: "Mine", style: { color: "#FF0000", fontSize: 99 } });
    expect(byId(doc, copy[0])).toMatchObject({ width: 300, fill: { color: "#ABCDEF" } });
    expect(first(doc).nodes.filter((n) => n.name === "new").sort((a, b) => a.x - b.x)).toMatchObject([{ x: 250, y: 50 }, { x: 750, y: 350 }]);
    const reset = resetInstance(doc, id, copy);
    expect(byId(reset, copy[1])).toMatchObject({ text: "Text", style: { color: "#00FF00" } });
    // Updating again without changes keeps everything as it is.
    expect(first(updateComponent(doc, id, main)).nodes).toEqual(first(doc).nodes);
  });
  it("keep the size and the angle of each use", () => {
    const made = make();
    const { id, main, copy } = made;
    let { doc } = made;
    doc = updateNodes(doc, id, copy, (n) => (n.type === "shape" ? { ...n, x: 400, y: 250, width: 400, height: 200 } : { ...n, x: 440, y: 290, width: 200, height: 80 }));
    doc = updateNodes(doc, id, [main[1] ?? ""], (n) => ({ ...n, x: 70, width: 50 }));
    doc = updateComponent(doc, id, main);
    expect(byId(doc, copy[0])).toMatchObject({ x: 400, y: 250, width: 400, height: 200 });
    expect(byId(doc, copy[1])).toMatchObject({ x: 540, y: 290, width: 100 });
  });
  it("can be updated from any use, wherever it is", () => {
    const made = make();
    const { id, main, copy } = made;
    let { doc } = made;
    doc = updateNodes(doc, id, copy, (n) => ({ ...n, ...rotateFrame(n, 90, { x: 600, y: 350 }) }));
    doc = updateNodes(doc, id, [copy[0] ?? ""], (n) => (n.type === "shape" ? { ...n, fill: solid("#ABCDEF") } : n));
    const before = first(doc).nodes;
    doc = updateComponent(doc, id, copy);
    const rounded = (nodes: readonly SceneNode[]) => nodes.map((n) => [n.x, n.y, n.width, n.height, n.rotation].map((v) => Math.round(v * 100) / 100 + 0));
    expect(rounded(first(doc).nodes)).toEqual(rounded(before));
    expect(byId(doc, main[0])).toMatchObject({ fill: { color: "#ABCDEF" } });
  });
  it("become ordinary objects", () => {
    const { doc, id, component, copy } = make();
    expect(first(ungroup(doc, id, copy)).nodes.slice(2)).toMatchObject([{ part: null, groups: [] }, { part: null, groups: [] }]);
    const without = removeComponent(doc, component.id);
    expect(first(without).nodes.every((n) => n.part === null && n.groups.length === 1)).toBe(true);
    expect(deserializeDocument(serializeDocument(doc, () => undefined)).doc).toEqual(doc);
  });
});
