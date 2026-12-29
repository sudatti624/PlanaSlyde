import { describe, expect, it } from "vitest";
import { REST } from "./animation";
import { cloneNodes, cloneSlide, insertSlide, removeSlide } from "./commands";
import { createDocument, createShape } from "./factory";
import { edgeById, linkEdge, readAddress, withHidden, withToggles } from "./links";
import type { PlanaDocument, SceneNode } from "./model";

const shape = (name: string, change: Partial<SceneNode> = {}) => ({ ...createShape(name, "rectangle", { x: 0, y: 0, width: 10, height: 10 }), ...change }) as SceneNode;
const withNodes = (nodes: SceneNode[]): PlanaDocument => {
  const doc = createDocument("t", "s", { width: 100, height: 100 });
  const id = doc.slideOrder[0] ?? "";
  const slide = doc.slides[id];
  if (!slide) throw new Error("no slide");
  return { ...doc, slides: { [id]: { ...slide, nodes } } };
};

const twice = (doc: PlanaDocument): PlanaDocument => {
  const id = doc.slideOrder[0] ?? "";
  const slide = doc.slides[id];
  if (!slide) throw new Error("no slide");
  return insertSlide(doc, cloneSlide(slide, "copy"), id);
};

describe("addresses", () => {
  it("completes what people type", () => {
    expect(["example.com", " https://a.example/x?y=1 ", "me@example.com", "localhost:3000", "http://b.example"].map(readAddress))
      .toEqual(["https://example.com/", "https://a.example/x?y=1", "mailto:me@example.com", "https://localhost:3000/", "http://b.example/"]);
  });
  it("refuses everything that could start something", () => {
    for (const bad of ["", "a b", "javascript:alert(1)", "file:///C:/x.exe", "ms-settings:display", "C:\\x.exe", "hello", "data:text/html,x"]) expect(readAddress(bad)).toBeNull();
  });
});

describe("buttons", () => {
  const box = shape("box", { visible: false });
  const button = shape("button", { action: { type: "toggle", nodes: [box.id] } });
  it("lets hidden objects wait for their button", () => {
    const doc = withNodes([box, button, shape("other", { visible: false })]);
    const { doc: played, waiting } = withHidden(doc);
    const id = doc.slideOrder[0] ?? "";
    expect(waiting.get(id)).toEqual(new Set([box.id]));
    expect(played.slides[id]?.nodes.map((n) => n.visible)).toEqual([true, true, false]);
    const plain = withNodes([shape("a")]);
    expect(withHidden(plain).doc).toBe(plain);
  });
  it("is stronger than animations", () => {
    const poses = new Map([["a", { ...REST, visible: false }], ["b", { ...REST, x: 5 }]]);
    const result = withToggles(poses, new Map([["a", true], ["b", false], ["c", false]]));
    expect([result.get("a")?.visible, result.get("b"), result.get("c")?.visible]).toEqual([true, { ...REST, x: 5, visible: false }, false]);
    expect(withToggles(poses, new Map())).toBe(poses);
  });
  it("points copies to each other", () => {
    const [a, b] = cloneNodes([box, button]);
    expect(b?.action).toEqual({ type: "toggle", nodes: [a?.id] });
    expect(cloneNodes([button])[0]?.action).toEqual(button.action);
  });
});

describe("ways", () => {
  it("uses the connection of the flow or a short one", () => {
    const first = withNodes([]);
    const doc = twice(first);
    const [a = "", b = ""] = doc.slideOrder;
    expect(linkEdge(doc, a, b)).toBe(doc.flow.edges[0]);
    const back = linkEdge(doc, b, a);
    expect(back).toMatchObject({ from: b, to: a, transition: { type: "fade" } });
    expect(edgeById(doc, back?.id ?? "")).toEqual(back);
    expect([linkEdge(doc, a, a), linkEdge(doc, a, "x"), edgeById(doc, null), edgeById(doc, "link:a")]).toEqual([null, null, null, null]);
  });
  it("forgets slides that are gone", () => {
    const first = withNodes([]);
    const doc = twice(first);
    const [a = "", b = ""] = doc.slideOrder;
    const linked = { ...doc, slides: { ...doc.slides, [a]: { ...(doc.slides[a] as NonNullable<(typeof doc.slides)[string]>), nodes: [shape("x", { action: { type: "slide", slide: b } })] } } };
    expect(removeSlide(linked, b).slides[a]?.nodes[0]?.action).toBeNull();
  });
});
