import { describe, expect, it } from "vitest";
import * as chart from "./chart";
import { addNodes } from "./commands";
import { createDocument, DEFAULT_TEXT_STYLE } from "./factory";
import type { ChartKind, ChartNode } from "./model";
import { deserializeDocument, DocumentFormatError, serializeDocument } from "./serialize";

const { fontFamily, fontWeight, italic, underline, color } = DEFAULT_TEXT_STYLE;
const DATA = [["", "今年", "昨年"], ["春", "120", "100"], ["夏", "80", "90"], ["秋", "150", "70"]];
const make = (kind: ChartKind = "column", change: Partial<ChartNode> = {}, data = DATA): ChartNode =>
  ({ ...chart.createChart("c", kind, { x: 0, y: 0, width: 1000, height: 600 }, chart.dataOf(data), { fontFamily, fontWeight, italic, underline, color, fontSize: 20 }), legend: "none", ...change });
const measure = (s: string) => [...s].length * 10;
const layout = (n: ChartNode) => chart.layoutChart(n, measure);

describe("numbers", () => {
  it("reads what spreadsheets show", () => {
    expect(["1,234", "¥500", "12.5%", "△3", "(40)", "１２", "-1.5e3", " 7 "].map(chart.parseNumber)).toEqual([1234, 500, 12.5, -3, -40, 12, -1500, 7]);
    expect(["", "春", "1-2", "--1", "2024/1/1", "Infinity", "1e99"].map(chart.parseNumber)).toEqual(Array(7).fill(null));
  });
  it("writes them the same everywhere", () => {
    expect([1234567, -0.5, 0.001, 12.345, 1e6].map((v) => chart.formatNumber(v))).toEqual(["1,234,567", "-0.5", "0", "12.35", "1,000,000"]);
  });
  it("finds round numbers for the axis", () => {
    expect(chart.scaleOf(0, 150, 5, null, null)).toEqual({ min: 0, max: 150, ticks: [0, 50, 100, 150], decimals: 0 });
    expect(chart.scaleOf(-3, 7, 5, null, null)).toMatchObject({ min: -4, max: 8 });
    expect(chart.scaleOf(0, 0.3, 3, null, null).ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(chart.scaleOf(0, 90, 5, 10, 95)).toMatchObject({ min: 10, max: 95 });
    expect(chart.scaleOf(5, 5, 4, null, null).ticks.length).toBeGreaterThan(1);
    expect(chart.scaleOf(0, 10, 4, 50, null).max).toBeGreaterThan(50);
  });
});

describe("data", () => {
  it("turns into a grid and back", () => {
    expect(chart.chartGrid(make())).toEqual(DATA);
    expect(make().series[1]).toEqual({ name: "昨年", values: [100, 90, 70] });
  });
  it("fills in cells and grows", () => {
    const n = chart.fillChart(make(), 3, 2, [["5", "6"], ["7", "8"]]);
    expect(chart.chartGrid(n)).toEqual([["", "今年", "昨年", ""], ["春", "120", "100", ""], ["夏", "80", "90", ""], ["秋", "150", "5", "6"], ["", "", "7", "8"]]);
    expect(chart.isValidChart(n)).toBe(true);
  });
  it("replaces everything with a whole table", () => {
    const n = chart.fillChart(make(), 2, 1, [["月", "売上"], ["1月", "10"], ["2月", "20"]]);
    expect(n.categories).toEqual(["1月", "2月"]);
    expect(n.series).toEqual([{ name: "売上", values: [10, 20] }]);
  });
  it("keeps the limits", () => {
    const n = chart.fillChart(make(), 0, 0, Array.from({ length: 300 }, () => Array.from({ length: 20 }, () => "1")));
    expect([n.categories.length, n.series.length]).toEqual([200, 12]);
  });
  it("keeps the colors of what remains", () => {
    const n = chart.removeSeries(make(), 0);
    expect(n.series.map((s) => s.name)).toEqual(["昨年"]);
    expect(chart.chartColor(n, 0)).toBe(chart.CHART_COLORS[1]);
    expect(chart.chartColor(chart.removeCategory(make("pie"), 1), 1)).toBe(chart.CHART_COLORS[2]);
    expect(chart.chartColor(chart.removeCategory(make(), 1), 1)).toBe(chart.CHART_COLORS[1]);
    expect(chart.removeSeries(n, 0)).toBe(n);
    expect(chart.recolorChart({ ...n, colors: [] }, 2, "#123456").colors).toHaveLength(3);
  });
});

describe("layout", () => {
  it("draws columns from zero, side by side", () => {
    const { bars, rules } = layout(make());
    expect(bars).toHaveLength(6);
    const base = rules.find((r) => r.strong)?.y1 ?? 0;
    for (const b of bars) expect(b.y + b.height).toBeCloseTo(base);
    expect((bars[0]?.height ?? 0) / (bars[1]?.height ?? 1)).toBeCloseTo(1.2);
    expect((bars[0]?.x ?? 0) + (bars[0]?.width ?? 0)).toBeLessThan(bars[1]?.x ?? 0);
  });
  it("puts negative values on the other side", () => {
    const { bars, rules } = layout(make("column", {}, [["", "a"], ["x", "10"], ["y", "-10"]]));
    const base = rules.find((r) => r.strong)?.y1 ?? 0;
    expect(bars.map((b) => b.end)).toEqual(["top", "bottom"]);
    expect(bars[1]?.y).toBeCloseTo(base);
  });
  it("stacks", () => {
    const { bars } = layout(make("bar", { stacked: true }));
    expect(bars[1]?.x).toBeGreaterThan((bars[0]?.x ?? 0) + (bars[0]?.width ?? 0));
    expect(bars.map((b) => b.end)).toEqual([null, "right", null, "right", null, "right"]);
    expect(bars[0]?.y).toBe(bars[1]?.y);
  });
  it("breaks lines where values are missing", () => {
    const { lines, dots } = layout(make("line", {}, [["", "a"], ["1", "5"], ["2", "6"], ["3", ""], ["4", "7"]]));
    expect(lines.map((l) => l.points.length)).toEqual([2]);
    expect(dots).toHaveLength(3);
  });
  it("adds up the values of stacked areas, whatever their sign", () => {
    const { lines } = layout(make("area", { stacked: true, min: 0, max: 100 }, [["", "a", "b"], ["x", "50", "30"], ["y", "50", "-20"]]));
    const heights = lines.map((l) => l.points.map((p) => p.y));
    expect(heights[1]?.[0]).toBeLessThan(heights[0]?.[0] ?? 0);
    expect(heights[1]?.[1]).toBeGreaterThan(heights[0]?.[1] ?? 0);
  });
  it("divides pies, and ignores what cannot be a part", () => {
    const { slices, texts } = layout(make("pie", {}, [["", "a"], ["x", "75"], ["y", "25"], ["z", "-5"]]));
    expect(slices.map((s) => (s.to - s.from) / Math.PI)).toEqual([1.5, 0.5]);
    expect(texts.map((t) => t.text)).toEqual(["75%", "25%"]);
    expect(layout(make("pie", {}, [["", "a"], ["x", ""]])).slices).toHaveLength(1);
  });
  it("shows a legend only when there is something to tell apart", () => {
    const words = (n: ChartNode) => layout(n).texts.map((t) => t.text);
    expect(words(make("column", { legend: "top" }))).toContain("今年");
    expect(words(make("column", { legend: "top" }, DATA.map((r) => r.slice(0, 2))))).not.toContain("今年");
    expect(words(make("donut", { legend: "right" }))).toEqual(expect.arrayContaining(["春", "夏", "秋"]));
  });

  const many = Array.from({ length: 200 }, (_, r) => [`とても長い名前の項目 ${r}`, String(r * 997 - 5000), String(-r), "3"]);
  const cases = (["column", "bar", "line", "area", "pie", "donut"] as const).flatMap((kind) =>
    [DATA, [["", "a", "b", "c"], ...many.slice(0, 7)], [["", "a", "b", "c"], ...many], [["", ""], ["", ""]]].flatMap((data) =>
      [[1000, 600], [300, 900], [120, 60], [3, 2]].flatMap(([width = 0, height = 0]) =>
        (["none", "top", "right", "bottom"] as const).map((legend) => make(kind, { width, height, legend, labels: true, stacked: legend === "top" }, data)))));
  it("stays inside of its frame, whatever the size and the data", () => {
    for (const n of cases) {
      const { texts, bars, slices, dots, lines, rules } = layout(n);
      const what = `${n.kind} ${n.width}x${n.height} ${n.legend} ${n.categories.length}`;
      const inside = (x0: number, y0: number, x1: number, y1: number) =>
        expect(x0 >= -15 && y0 >= -15 && x1 <= n.width + 15 && y1 <= n.height + 15, `${what}: ${[x0, y0, x1, y1].join()}`).toBe(true);
      for (const t of texts) inside(t.x, t.y, t.x + t.width, t.y);
      for (const b of bars) inside(b.x, b.y, b.x + b.width, b.y + b.height);
      for (const s of slices) inside(s.x - s.radius, s.y - s.radius, s.x + s.radius, s.y + s.radius);
      for (const p of [...dots, ...lines.flatMap((l) => l.points)]) inside(p.x, p.y, p.x, p.y);
      expect(rules.every((r) => [r.x1, r.x2, r.y1, r.y2].every(Number.isFinite)), what).toBe(true);
    }
  });
  it("does not write texts over each other", () => {
    for (const n of cases.filter((c) => c.width >= 300 && c.kind !== "bar")) {
      const { texts } = layout(n);
      texts.forEach((a, i) => {
        for (const b of texts.slice(i + 1))
          expect(Math.abs(a.y - b.y) < 12 && a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1, `${n.kind} ${n.width} ${n.legend} ${n.categories.length}: ${a.text} / ${b.text}`).toBe(false);
      });
    }
  });
});

it("is saved and checked", () => {
  const doc = createDocument("t", "s");
  const id = doc.slideOrder[0] ?? "";
  const n = make();
  const files = (node: ChartNode) => serializeDocument(addNodes(doc, id, [node]), () => undefined);
  expect(deserializeDocument(files(n)).doc.slides[id]?.nodes).toEqual([n]);
  expect(() => deserializeDocument(files({ ...n, categories: ["x"] }))).toThrow(DocumentFormatError);
});
