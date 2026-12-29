import { describe, expect, it } from "vitest";
import { addNodes } from "./commands";
import { checkSlide } from "./checks";
import { createDocument, DEFAULT_TEXT_STYLE } from "./factory";
import type { TableNode } from "./model";
import { deserializeDocument, DocumentFormatError, serializeDocument } from "./serialize";
import * as table from "./table";

const style = { ...DEFAULT_TEXT_STYLE, fontSize: 20, lineHeight: 1 };
/** a1 b1 c1 / a2 b2 c2 / a3 b3 c3, 300 wide, each row 40 high. */
const make = (): TableNode => table.createTable("t", { x: 100, y: 50, width: 300 }, [1, 2, 3].map((r) => ["a", "b", "c"].map((c) => `${c}${r}`)), style);
const texts = (t: TableNode) => t.cells.map((line) => line.map((c) => c.text).join(","));
const at = (row: number, column: number) => ({ row, column });
const range = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right });
const valid = (t: TableNode) => {
  expect(table.ownersOf(t.cells)).not.toBeNull();
  expect(t.cells.every((line) => line.length === t.columns.length) && t.cells.length === t.rows.length).toBe(true);
  expect(t.width).toBeCloseTo(t.columns.reduce((a, b) => a + b, 0));
  expect(t.height).toBeCloseTo(t.rows.reduce((a, r) => a + r.height, 0));
};

describe("rows and columns", () => {
  it("inserts next to others, with their look and size", () => {
    const styled = table.styleCells(make(), range(1, 0, 1, 2), { color: "#FF0000" });
    const t = table.insertLines(styled, "row", 2);
    expect(texts(t)).toEqual(["a1,b1,c1", "a2,b2,c2", ",,", "a3,b3,c3"]);
    expect(t.cells[2]?.[1]?.style.color).toBe("#FF0000");
    expect(t).toMatchObject({ x: 100, y: 50, height: 160 });
    valid(t);
    const wide = table.insertLines(make(), "column", 0, 2);
    expect(texts(wide)[0]).toBe(",,a1,b1,c1");
    expect(wide.width).toBe(500);
    valid(wide);
  });
  it("widens merged cells when something is inserted inside, and only then", () => {
    const merged = table.mergeCells(make(), range(0, 0, 1, 1));
    expect(table.insertLines(merged, "row", 1).cells[0]?.[0]).toMatchObject({ rowSpan: 3, colSpan: 2 });
    expect(table.insertLines(merged, "row", 2).cells[0]?.[0]).toMatchObject({ rowSpan: 2 });
    expect(table.insertLines(merged, "row", 0).cells[1]?.[0]).toMatchObject({ rowSpan: 2 });
    for (const i of [0, 1, 2, 3]) for (const axis of ["row", "column"] as const) valid(table.insertLines(merged, axis, i));
  });
  it("keeps what remains of a merged cell", () => {
    const merged = table.mergeCells(make(), range(0, 0, 1, 1));
    const t = table.removeLines(merged, "row", 0, 0);
    expect(t.cells[0]?.[0]).toMatchObject({ text: "a1\nb1\na2\nb2", rowSpan: 1, colSpan: 2 });
    valid(t);
    for (const axis of ["row", "column"] as const) for (const i of [0, 1, 2]) valid(table.removeLines(merged, axis, i, i));
    expect(texts(table.removeLines(merged, "row", 0, 1))).toEqual(["a3,b3,c3"]);
  });
  it("never removes the last one or grows over the limit", () => {
    const t = make();
    expect(table.removeLines(t, "row", 0, 2)).toBe(t);
    expect(table.insertLines(t, "column", 0, 48)).toBe(t);
  });
});

describe("merging", () => {
  it("collects the texts and gives the places back", () => {
    const merged = table.mergeCells(make(), range(1, 1, 2, 2));
    expect(merged.cells[1]?.[1]).toMatchObject({ text: "b2\nc2\nb3\nc3", rowSpan: 2, colSpan: 2 });
    expect(table.visibleCells(merged)).toHaveLength(6);
    expect(table.cellAt(merged, { x: 390, y: 160 })).toEqual(at(1, 1));
    valid(merged);
    const split = table.splitCells(merged, range(1, 1, 2, 2));
    expect(table.visibleCells(split)).toHaveLength(9);
    valid(split);
  });
  it("never cuts a merged cell", () => {
    const merged = table.mergeCells(make(), range(0, 0, 1, 1));
    expect(table.wholeCells(merged, at(1, 1), at(2, 2))).toEqual(range(0, 0, 2, 2));
    expect(table.wholeCells(merged, at(1, 0))).toEqual(range(0, 0, 1, 1));
    expect(table.wholeCells(merged, at(-5, 9))).toEqual(range(0, 2, 0, 2));
  });
  it("draws no line through a merged cell", () => {
    expect(table.tableLines(make())).toHaveLength(8);
    const lines = table.tableLines(table.mergeCells(make(), range(0, 0, 0, 2)));
    expect(lines).toContainEqual({ x1: 100, x2: 100, y1: 40, y2: 120 });
    expect(lines).not.toContainEqual({ x1: 100, x2: 100, y1: 0, y2: 120 });
  });
});

describe("size", () => {
  const lines = (n: number) => () => n * 20;
  it("makes rows higher for their text and lower again", () => {
    const tall = table.fitTable(make(), (t) => (t.text === "b2" ? 100 : 20));
    expect(tall.rows.map((r) => r.height)).toEqual([40, 120, 40]);
    expect(tall).toMatchObject({ y: 50, height: 200 });
    expect(table.fitTable(tall, lines(1)).height).toBe(120);
    const t = make();
    expect(table.fitTable(t, lines(1))).toBe(t);
  });
  it("gives the last row the space that a merged cell lacks", () => {
    const merged = table.mergeCells(make(), range(0, 0, 1, 0));
    expect(table.fitTable(merged, (t) => (t.text.includes("a1") ? 100 : 20)).rows.map((r) => r.height)).toEqual([40, 80, 40]);
  });
  it("follows its frame, but not below the text", () => {
    const t = table.fitTable({ ...make(), width: 600, height: 240 }, lines(1));
    expect(t.columns).toEqual([200, 200, 200]);
    expect(t.rows.map((r) => r.height)).toEqual([80, 80, 80]);
    expect(table.fitTable({ ...make(), height: 10 }, lines(1)).height).toBe(120);
  });
  it("moves the lines between columns without changing the width", () => {
    expect(table.moveDivider(make(), "column", 0, 30).columns).toEqual([130, 70, 100]);
    expect(table.moveDivider(make(), "column", 0, 500).columns).toEqual([184, 16, 100]);
    expect(table.moveDivider(make(), "row", 0, 30).height).toBe(150);
    expect(table.dividerAt(make(), { x: 201, y: 60 }, 3)).toEqual({ axis: "column", index: 0 });
    expect(table.dividerAt(make(), { x: 250, y: 131 }, 3)).toEqual({ axis: "row", index: 1 });
    expect(table.dividerAt(make(), { x: 250, y: 70 }, 3)).toBeNull();
  });
});

describe("style", () => {
  it("goes from the table over the header to the cell", () => {
    const t = table.styleCells(make(), range(0, 1, 1, 1), { color: "#00FF00", italic: true });
    expect(table.cellStyle(t, at(0, 0))).toMatchObject({ color: "#FFFFFF", fontWeight: 700 });
    expect(table.cellStyle(t, at(0, 1))).toMatchObject({ color: "#00FF00", fontWeight: 700, italic: true });
    expect(table.cellStyle(t, at(1, 0))).toMatchObject({ color: "#202020", fontWeight: 400 });
    const all = table.styleCells(t, null, { color: "#0000FF" });
    expect(table.cellStyle(all, at(1, 1))).toMatchObject({ color: "#0000FF", italic: true });
    expect(table.cellStyle(all, at(0, 0)).color).toBe("#0000FF");
  });
  it("stripes the rows below the header", () => {
    const t = { ...make(), stripe: "#EEEEEE" };
    expect([0, 1, 2].map((r) => table.cellFill(t, at(r, 0)))).toEqual(["#8068F5", null, "#EEEEEE"]);
  });
});

describe("text with tabs", () => {
  it("reads what spreadsheets copy", () => {
    expect(table.parseTabText('a\tb\r\n"x ""y""\nz"\t2\r\n')).toEqual([["a", "b"], ['x "y"\nz', "2"]]);
    expect(table.parseTabText("a\nb\n", true)).toEqual([["a"], ["b"]]);
  });
  it("leaves ordinary text alone", () => {
    for (const s of ["a\nb", "a\tb\nplain line", '"open\tb', "one"]) expect(table.parseTabText(s)).toBeNull();
    expect(table.parseTabText("one", true)).toBeNull();
  });
  it("round-trips and grows the table where needed", () => {
    const t = table.changeCells(make(), range(0, 0, 0, 0), (c) => ({ ...c, text: 'q"\n\t' }));
    expect(table.parseTabText(table.toTabText(t))).toEqual(t.cells.map((l) => l.map((c) => c.text)));
    expect(table.toTabText(t, range(1, 1, 2, 2))).toBe("b2\tc2\nb3\tc3");
    const filled = table.fillCells(make(), at(2, 2), [["1", "2"], ["3", "4"]]);
    expect(texts(filled)).toEqual(["a1,b1,c1,", "a2,b2,c2,", "a3,b3,1,2", ",,3,4"]);
    valid(filled);
  });
});

describe("files", () => {
  const save = (t: TableNode) => {
    const doc = createDocument("t", "s");
    return serializeDocument(addNodes(doc, doc.slideOrder[0] ?? "", [t]), () => undefined);
  };
  it("round-trips a table with merged cells", () => {
    const t = table.styleCells(table.mergeCells(make(), range(0, 0, 1, 1)), range(2, 2, 2, 2), { align: "right" });
    expect(Object.values(deserializeDocument(save(t)).doc.slides)[0]?.nodes).toEqual([t]);
  });
  it("rejects tables that do not fit together", () => {
    const t = make();
    const span = (row: number, column: number, colSpan: number) => ({ ...t, cells: t.cells.map((l, r) => l.map((c, i) => (r === row && i === column ? { ...c, colSpan } : c))) });
    for (const broken of [{ ...t, columns: [1, 2] }, { ...t, cells: t.cells.slice(1) }, span(0, 2, 2)]) expect(() => deserializeDocument(save(broken))).toThrow(DocumentFormatError);
  });
  it("finds problems in tables", () => {
    const doc = createDocument("t", "s");
    const id = doc.slideOrder[0] ?? "";
    const kinds = (t: TableNode) => checkSlide(addNodes(doc, id, [t]), id).map((i) => i.kind);
    expect(kinds({ ...make(), header: { ...make().header, row: false } })).toEqual([]);
    expect(kinds({ ...make(), x: 1800, header: { row: true, column: false, fill: "#FFFFFF", color: "#EEEEEE" } })).toEqual(["outside", "contrast"]);
  });
});
