import { expect, it } from "vitest";
import { addNodes } from "./commands";
import { createDocument, createText } from "./factory";
import { missingFonts, usedFonts } from "./fonts";
import { textStyleSchema } from "./model";

const text = (fontFamily: string) => createText("t", "x", { x: 0, y: 0, width: 100, height: 0 }, { fontFamily });

it("tells which fonts a document needs", () => {
  const empty = createDocument("t", "s");
  const doc = addNodes(empty, empty.slideOrder[0] ?? "", [text("sans"), text("Meiryo"), text("游明朝"), text("游明朝")]);
  expect(usedFonts(doc)).toEqual(["游明朝", "Meiryo"]);
  expect(missingFonts(doc, ["meiryo", "Arial"])).toEqual(["游明朝"]);
});

it("accepts no font name that could leave its quotes", () => {
  const { style } = text("sans");
  expect(textStyleSchema.safeParse({ ...style, fontFamily: "游ゴシック Medium" }).success).toBe(true);
  for (const fontFamily of ["", 'a", serif', "a\\", "a\nb", "x".repeat(101)]) expect(textStyleSchema.safeParse({ ...style, fontFamily }).success, fontFamily).toBe(false);
});
