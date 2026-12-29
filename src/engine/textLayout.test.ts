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
