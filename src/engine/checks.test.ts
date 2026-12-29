import { describe, expect, it } from "vitest";
import { checkSlide } from "./checks";
import { contrastRatio } from "./color";
import { addNodes, updateSlide } from "./commands";
import { createDocument, createShape, createText, solid } from "./factory";
import type { SceneNode } from "./model";

const rect = { x: 100, y: 100, width: 600, height: 80 };
function check(...nodes: SceneNode[]) {
  const doc = createDocument("t", "1");
  const id = doc.slideOrder[0] ?? "";
  return checkSlide(updateSlide(addNodes(doc, id, nodes), id, (s) => ({ ...s, background: solid("#FFFFFF") })), id).map((i) => i.kind);
}

describe("slide checks", () => {
  it("computes contrast like WCAG", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 1);
  });
  it("accepts a readable slide", () => {
    expect(check(createText("a", "Title", rect), createText("b", "Text", { ...rect, y: 300 }))).toEqual([]);
  });
  it("finds text outside, overlapping, tiny, empty and faint", () => {
    expect(check(createText("a", "x", { ...rect, x: 1500 }))).toEqual(["outside"]);
    expect(check(createText("a", "x", rect), createText("b", "y", { ...rect, y: 120 }))).toEqual(["overlap"]);
    expect(check(createText("a", "x", rect, { fontSize: 12 }))).toEqual(["smallText"]);
    expect(check(createText("a", " ", rect))).toEqual(["emptyText"]);
    expect(check(createText("a", "x", rect, { color: "#EEEEEE" }))).toEqual(["contrast"]);
  });
  it("judges the contrast against the box behind the text", () => {
    const box = { ...createShape("s", "rectangle", { x: 0, y: 0, width: 1000, height: 400 }), fill: solid("#202020") };
    expect(check(box, createText("a", "x", rect, { color: "#FFFFFF" }))).toEqual([]);
    expect(check(box, createText("a", "x", rect))).toEqual(["contrast"]);
  });
});
