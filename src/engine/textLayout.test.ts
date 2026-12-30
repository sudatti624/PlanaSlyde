import { describe, expect, it } from "vitest";
import { breakLines, listMarkers, splitParagraphs } from "./textLayout";

/** Full-width characters are 10 wide, everything else 5. */
const measure = (s: string) => Array.from(s).reduce((w, c) => w + (/[\u3000-\uffef]/.test(c) ? 10 : 5), 0);
const lines = (text: string, width: number) => breakLines(text, width, measure);

describe("breakLines", () => {
  it("wraps Japanese between characters", () => {
    expect(lines("あいうえおかきく", 40)).toEqual(["あいうえ", "おかきく"]);
  });
  it("does not start a line with closing punctuation or small kana", () => {
    expect(lines("あいうえ。おか", 40)).toEqual(["あいう", "え。おか"]);
    expect(lines("あいうシャツ", 40)).toEqual(["あいう", "シャツ"]);
    expect(lines("データベース", 40)).toEqual(["データ", "ベース"]);
  });
  it("does not end a line with an opening bracket", () => {
    expect(lines("あいう「えお」", 40)).toEqual(["あいう", "「えお」"]);
  });
  it("keeps Latin words whole inside Japanese text", () => {
    expect(lines("これはPlanaです", 50)).toEqual(["これは", "Planaです"]);
  });
  it("wraps at spaces and drops them at the line end", () => {
    expect(lines("hello big world", 50)).toEqual(["hello big", "world"]);
  });
  it("breaks overlong words and never splits a grapheme", () => {
    expect(lines("abcdefgh", 20)).toEqual(["abcd", "efgh"]);
    const family = "👨‍👩‍👧";
    expect(lines(family + family, 1)).toEqual([family, family]);
  });
  it("breaks long lines at the same places as short ones", () => {
    for (const [unit, count] of [["あ", 1000], ["a", 2000], ["ab ", 667]] as const) {
      const broken = lines(unit.repeat(3000), 10_000);
      expect(broken[0]).toBe(unit.repeat(count).trimEnd());
      expect(broken.join("").replaceAll(" ", "")).toBe(unit.repeat(3000).replaceAll(" ", ""));
    }
  });
  it("does not measure a long line again for every letter", () => {
    for (const text of ["あ".repeat(100_000), "a".repeat(100_000), `a${" ".repeat(99_998)}b`]) {
      let measured = 0;
      expect(breakLines(text, 1e9, (s) => (measured += s.length, s.length))).toEqual([text]);
      expect(measured).toBeLessThan(5_000_000);
    }
  });
  it("keeps explicit and empty lines", () => {
    expect(lines("a\r\n\nb\n", 100)).toEqual(["a", "", "b", ""]);
    expect(lines("", 100)).toEqual([""]);
  });
});

describe("listMarkers", () => {
  const paragraphs = splitParagraphs("a\r\n\nb\n　\nc");
  it("leaves empty paragraphs out, also when counting", () => {
    expect(listMarkers(paragraphs, "number")).toEqual(["1.", null, "2.", null, "3."]);
    expect(listMarkers(paragraphs, "bullet")).toEqual(["•", null, "•", null, "•"]);
  });
  it("marks nothing without a list", () => {
    expect(listMarkers(paragraphs, "none")).toEqual([null, null, null, null, null]);
  });
});
