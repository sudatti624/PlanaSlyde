import { readFileSync } from "node:fs";
import { decompress } from "brotli/decompress";
import * as hb from "harfbuzzjs";
import { expect, it } from "vitest";
import { readWoff2 } from "./woff2";

const file = new Uint8Array(readFileSync("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"));

it("reads outlines, widths and variations", () => {
  const face = new hb.Face(new hb.Blob(readWoff2(file, decompress)));
  expect(face.upem).toBe(2048);
  const look = (weight: number) => {
    const font = new hb.Font(face);
    font.setVariations([new hb.Variation("wght", weight)]);
    const glyph = font.nominalGlyph(65) ?? 0;
    return { width: font.glyphHAdvance(glyph), path: font.glyphToPath(glyph) };
  };
  // The same as from the decoder of the inventors of the format.
  expect(look(400)).toEqual({ width: 1413, path: "M52,0L593,1490L813,1490L1361,0L1161,0L845,884Q816,966 777.5,1088.5Q739,1211 684,1401L720,1401Q666,1209 626.5,1084.5Q587,960 561,884L254,0L52,0ZM324,416L324,582L1089,582L1089,416L324,416Z" });
  expect(look(700).width).toBe(1529);
});

it("refuses other and damaged files", () => {
  expect(() => readWoff2(new Uint8Array(60), decompress)).toThrow("Not a WOFF2 file");
  expect(() => readWoff2(file.subarray(0, 5000), decompress)).toThrow();
});
