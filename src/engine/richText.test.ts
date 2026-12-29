import { describe, expect, it } from "vitest";
import { createText } from "./factory";
import { editText, normalizeSpans, shiftLevels, styleAt, styledRuns, styleLetters, withText } from "./richText";
import { breakParagraph, listMarkers } from "./textLayout";

const node = (text: string) => createText("t", text, { x: 0, y: 0, width: 100, height: 10 });
const RED = { color: "#FF0000" };
const red = (text: string, start: number, end: number) => styleLetters(node(text), RED, { start, end });
const places = (n: { spans: { start: number; end: number }[] }) => n.spans.map((s) => [s.start, s.end]);

describe("spans", () => {
  it("change a part, and the text itself without one", () => {
    const n = red("abcdef", 2, 4);
    expect(n.spans).toEqual([{ start: 2, end: 4, style: RED }]);
    expect(n.style.color).not.toBe("#FF0000");
    expect(styleLetters(n, { color: "#00FF00", fontSize: 9 })).toMatchObject({ spans: [], style: { color: "#00FF00", fontSize: 9 } });
    expect(styleLetters(n, { fontWeight: 700 }).spans).toEqual(n.spans);
    expect(red("abc", 0, 3)).toMatchObject({ spans: [], style: RED });
  });
  it("change the size for all, because only whole texts have one", () => {
    expect(styleLetters(node("abc"), { fontSize: 9, italic: true }, { start: 0, end: 1 })).toMatchObject({ style: { fontSize: 9, italic: false }, spans: [{ start: 0, end: 1, style: { italic: true } }] });
  });
  it("combine where they overlap, and join neighbours", () => {
    const n = styleLetters(red("abcdef", 0, 4), { italic: true }, { start: 2, end: 6 });
    expect(n.spans).toEqual([{ start: 0, end: 2, style: RED }, { start: 2, end: 4, style: { ...RED, italic: true } }, { start: 4, end: 6, style: { italic: true } }]);
    expect(normalizeSpans([{ start: 0, end: 2, style: RED }, { start: 2, end: 9, style: RED }], 5)).toEqual([{ start: 0, end: 5, style: RED }]);
    expect(styledRuns(n, 1, 5).map((r) => [r.start, r.end, r.style.italic])).toEqual([[1, 2, false], [2, 4, true], [4, 5, true]]);
    expect(styleAt(n, 5).italic).toBe(true);
  });
  it("follow the letters when the text changes", () => {
    const n = red("abcdef", 2, 4);
    expect(places(editText(n, 0, 0, "xy"))).toEqual([[4, 6]]);
    expect(places(editText(n, 4, 4, "x"))).toEqual([[2, 5]]);
    expect(places(editText(n, 2, 2, "x"))).toEqual([[3, 5]]);
    expect(places(editText(n, 3, 3, "xy"))).toEqual([[2, 6]]);
    expect(places(editText(n, 1, 3, ""))).toEqual([[1, 2]]);
    expect(places(editText(n, 0, 6, ""))).toEqual([]);
    expect(places(editText(n, 2, 4, "xyz"))).toEqual([[2, 5]]);
    expect(places(withText(n, "abXcdef"))).toEqual([[3, 5]]);
    expect(withText(n, "zz")).toMatchObject({ text: "zz", spans: [] });
  });
});

describe("levels", () => {
  it("belong to the paragraphs", () => {
    const n = shiftLevels({ ...node("a\nb\nc") }, 1, { start: 2, end: 3 });
    expect(n.levels).toEqual([0, 1]);
    expect(editText(n, 3, 3, "\nx").levels).toEqual([0, 1, 1]);
    expect(editText(n, 1, 2, "").levels).toEqual([]);
    expect(editText(n, 0, 0, "x\n").levels).toEqual([0, 0, 1]);
    expect(shiftLevels(n, -1).levels).toEqual([]);
    expect(Array.from({ length: 9 }).reduce<typeof n>((m) => shiftLevels(m, 1), n).levels).toEqual([4, 4, 4]);
  });
  it("count on their own", () => {
    expect(listMarkers(["a", "b", "c", "d", "e"], "number", [0, 1, 1, 2, 0])).toEqual(["1.", "a.", "b.", "i.", "2."]);
    expect(listMarkers(["a", "b", "c", "d"], "number", [0, 1, 0, 1])).toEqual(["1.", "a.", "2.", "a."]);
    expect(listMarkers(["a", "b", "c"], "bullet", [0, 1, 2])).toEqual(["•", "–", "•"]);
    expect(listMarkers(Array<string>(28).fill("x"), "number", Array<number>(28).fill(1)).slice(-3)).toEqual(["z.", "aa.", "ab."]);
  });
});

it("breaks lines where wide letters need the room", () => {
  // The letters from the third on are twice as wide.
  const width = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => (start + i < 2 ? 10 : 20)).reduce((a, b) => a + b, 0);
  expect(breakParagraph("あいうえお", 45, width)).toEqual([{ start: 0, end: 3 }, { start: 3, end: 5 }]);
});
