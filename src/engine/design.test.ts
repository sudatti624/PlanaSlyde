import { expect, it } from "vitest";
import { designOf } from "./design";
import { createDocument, createShape, createText, solid } from "./factory";

it("counts colors, fonts and sizes", () => {
  const doc = createDocument("t", "s", { width: 100, height: 100 });
  const [slide] = Object.values(doc.slides);
  if (!slide) throw new Error("no slide");
  const box = { x: 0, y: 0, width: 10, height: 10 };
  // A text that looks like a color is none.
  const text = createText("#123456", "#ABCDEF", box, { color: "#ff0000", fontSize: 40, background: null });
  slide.nodes = [text, { ...text, id: "2" }, { ...createShape("a", "rectangle", box), fill: solid("#00FF00") }];
  const design = designOf(doc);
  expect(design.colors.find((c) => c.value === "#FF0000")).toEqual({ value: "#FF0000", count: 2 });
  expect(design.colors.some((c) => c.value === "#123456" || c.value === "#ABCDEF")).toBe(false);
  expect(design.fontSizes).toEqual([{ value: 40, count: 2 }]);
  expect(design.fonts).toEqual([{ value: text.style.fontFamily, count: 2 }]);
  expect(designOf(doc, 1).colors).toHaveLength(1);
});
