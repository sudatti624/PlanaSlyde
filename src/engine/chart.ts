/** Charts: their data as a grid of texts, and where everything is drawn. */
import { contrastRatio } from "./color";
import type { Rect } from "./geometry";
import { createId } from "./id";
import { LIMITS, type ChartKind, type ChartNode, type ChartStyle, type TextNode, type TextStyle } from "./model";

/** Neighbours can be told apart with every kind of colour vision. The order matters. */
export const CHART_COLORS = ["#8068F5", "#EB6834", "#1BAF7A", "#EDA100", "#2A78D6", "#E87BA4", "#008A17", "#E34948"] as const;
/** For everything after them. More hues could not be told apart. */
const OTHER_COLOR = "#8A8699";
const LINE_HEIGHT = 1.4;

export const isRound = (kind: ChartKind) => kind === "pie" || kind === "donut";
/** Pies color their slices, all others their series. */
export const chartColor = (n: Pick<ChartNode, "colors">, index: number) => n.colors[index] ?? OTHER_COLOR;
export const coloredNames = (n: ChartNode) => (isRound(n.kind) ? n.categories : n.series.map((s) => s.name));

// Data. The first row holds the names of the series, the first column those of the categories.

const FORMATS = /[\s,'¥$€£%円]/g;
/** Null for everything that is not a number. Understands what spreadsheets show. */
export function parseNumber(text: string): number | null {
  const plain = text.normalize("NFKC").replace(FORMATS, "").replace(/^[△▲−]/, "-").replace(/^\((.+)\)$/, "-$1");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain)) return null;
  const value = Number(plain);
  return Math.abs(value) <= LIMITS.chartValue ? value : null;
}

export const chartGrid = (n: ChartNode): string[][] => [
  ["", ...n.series.map((s) => s.name)],
  ...n.categories.map((name, i) => [name, ...n.series.map((s) => { const v = s.values[i]; return v === null || v === undefined ? "" : String(v); })]),
];

type ChartData = Pick<ChartNode, "categories" | "series">;
export function dataOf(grid: readonly (readonly string[])[]): ChartData {
  const [head = [], ...lines] = grid;
  const rows = lines.slice(0, LIMITS.chartCategories);
  const width = Math.min(LIMITS.chartSeries, Math.max(1, Math.max(head.length, ...rows.map((r) => r.length)) - 1));
  const name = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.chartName);
  return {
    categories: rows.length > 0 ? rows.map((r) => name(r[0])) : [""],
    series: Array.from({ length: width }, (_, c) => ({ name: name(head[c + 1]), values: rows.length > 0 ? rows.map((r) => parseNumber(r[c + 1] ?? "")) : [null] })),
  };
}

/** Has names above and beside its numbers, so it can replace all data at once. */
export function isWholeChart(texts: readonly (readonly string[])[]): boolean {
  const [head = [], ...rows] = texts;
  return head.length > 1 && rows.length > 0 && head.slice(1).every((s) => parseNumber(s) === null && s.trim() !== "") && rows.some((r) => r.slice(1).some((s) => parseNumber(s) !== null));
}

/** Writes texts from a place in the grid on. The data grows as far as the limits allow. */
export function fillChart(n: ChartNode, row: number, column: number, texts: readonly (readonly string[])[]): ChartNode {
  if (isWholeChart(texts)) return { ...n, ...dataOf(texts) };
  const grid = chartGrid(n);
  const width = Math.min(LIMITS.chartSeries + 1, Math.max(grid[0]?.length ?? 0, column + Math.max(0, ...texts.map((t) => t.length))));
  const height = Math.min(LIMITS.chartCategories + 1, Math.max(grid.length, row + texts.length));
  return {
    ...n,
    ...dataOf(Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => texts[r - row]?.[c - column] ?? grid[r]?.[c] ?? ""))),
  };
}

export const addCategory = (n: ChartNode, name: string): ChartNode =>
  (n.categories.length >= LIMITS.chartCategories ? n : { ...n, categories: [...n.categories, name], series: n.series.map((s) => ({ ...s, values: [...s.values, null] })) });
export const addSeries = (n: ChartNode, name: string): ChartNode =>
  (n.series.length >= LIMITS.chartSeries ? n : { ...n, series: [...n.series, { name, values: n.categories.map(() => null) }] });

/** What remains keeps its color. */
const withoutColor = (n: ChartNode, index: number) => {
  const removed = n.colors[index];
  return removed === undefined ? n.colors : [...n.colors.toSpliced(index, 1), removed];
};
export const removeCategory = (n: ChartNode, index: number): ChartNode =>
  (n.categories.length <= 1 ? n : {
    ...n, categories: n.categories.toSpliced(index, 1), series: n.series.map((s) => ({ ...s, values: s.values.toSpliced(index, 1) })),
    ...(isRound(n.kind) && { colors: withoutColor(n, index) }),
  });
export const removeSeries = (n: ChartNode, index: number): ChartNode =>
  (n.series.length <= 1 ? n : { ...n, series: n.series.toSpliced(index, 1), ...(!isRound(n.kind) && { colors: withoutColor(n, index) }) });

/** Colors up to the changed one are written down, so that none of them moves. */
export const recolorChart = (n: ChartNode, index: number, color: string): ChartNode =>
  ({ ...n, colors: Array.from({ length: Math.max(n.colors.length, index + 1) }, (_, i) => (i === index ? color : chartColor(n, i))) });

const STYLE_KEYS = ["fontFamily", "fontSize", "fontWeight", "italic", "underline", "color"] as const;
/** Takes over what applies to charts. */
export const styleChart = (n: ChartNode, style: Partial<TextStyle>): ChartNode =>
  ({ ...n, style: { ...n.style, ...Object.fromEntries(STYLE_KEYS.flatMap((k) => (style[k] === undefined ? [] : [[k, style[k]]]))) } });

export const chartTextStyle = (style: ChartStyle): TextStyle =>
  ({ ...style, align: "left", lineHeight: LINE_HEIGHT, letterSpacing: 0, list: "none", background: null, outline: null });

export function createChart(name: string, kind: ChartKind, rect: Rect, data: ChartData, style: ChartStyle): ChartNode {
  return {
    id: createId(), name, ...rect, rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal",
    type: "chart", kind, ...data, colors: [...CHART_COLORS], stacked: false, legend: isRound(kind) ? "right" : "top", labels: isRound(kind), axis: true, min: null, max: null, style,
  };
}

/** True when lists fit together. Files and AI applications can contain anything. */
export const isValidChart = (n: ChartNode) => n.series.every((s) => s.values.length === n.categories.length);

/** Everything that is written, for loading fonts. */
export const chartWords = (n: ChartNode) => [...n.categories, ...n.series.map((s) => s.name), "0123456789.,-%…"].join("");

// Numbers

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** The same on every computer, whatever its language. */
export function formatNumber(value: number, decimals = 2): string {
  const [whole = "0", fraction = ""] = Math.abs(value).toFixed(decimals).split(".");
  const rest = fraction.replace(/0+$/, "");
  const text = group(whole) + (rest && `.${rest}`);
  return value < 0 && text !== "0" ? `-${text}` : text;
}

/** Round numbers that enclose the data. Given ends stay as they are. */
export function scaleOf(low: number, high: number, count: number, min: number | null, max: number | null): { min: number; max: number; ticks: number[]; decimals: number } {
  let from = min ?? low;
  let to = max ?? high;
  if (from >= to) {
    if (max !== null && min === null) from = to - 1;
    else to = from + 1;
  }
  const raw = (to - from) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw * 0.999) ?? 10) * power;
  if (min === null) from = Math.floor(from / step + 1e-9) * step;
  if (max === null) to = Math.ceil(to / step - 1e-9) * step;
  const first = Math.ceil(from / step - 1e-9);
  const last = Math.floor(to / step + 1e-9);
  const decimals = Math.min(10, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
  return { min: from, max: to, ticks: Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => Number(((first + i) * step).toFixed(decimals))), decimals };
}

// Layout, in the coordinates of the object

export interface ChartBar extends Rect { color: string; /** The end that is rounded, if any. */ end: "top" | "bottom" | "left" | "right" | null; radius: number }
export interface ChartLayout {
  /** strong: where the values start. */
  rules: { x1: number; y1: number; x2: number; y2: number; strong: boolean }[];
  bars: ChartBar[];
  areas: { points: { x: number; y: number }[]; color: string; opacity: number }[];
  lines: { points: { x: number; y: number }[]; color: string; width: number }[];
  dots: { x: number; y: number; radius: number; color: string }[];
  slices: { x: number; y: number; radius: number; inner: number; from: number; to: number; color: string }[];
  /** x: left edge, y: middle of the line. */
  texts: { text: string; x: number; y: number; width: number; color: string }[];
}

type Measure = (text: string) => number;
const INKS = ["#202020", "#FFFFFF"] as const;
const inkFor = (fill: string) => (contrastRatio(INKS[1], fill) >= 3 ? INKS[1] : INKS[0]);

function shorten(text: string, width: number, measure: Measure): string {
  if (measure(text) <= width) return text;
  const letters = [...text];
  while (letters.length > 0 && measure(`${letters.join("")}…`) > width) letters.pop();
  return letters.length > 0 ? `${letters.join("")}…` : "";
}

export function layoutChart(n: ChartNode, measure: Measure): ChartLayout {
  const out: ChartLayout = { rules: [], bars: [], areas: [], lines: [], dots: [], slices: [], texts: [] };
  const f = n.style.fontSize;
  const line = f * LINE_HEIGHT;
  // Too small for a single word and a mark.
  if (n.width < f || n.height < line) return out;
  const gap = f * 0.5;
  const box = { left: 0, top: 0, right: n.width, bottom: n.height };
  const write = (text: string, x: number, y: number, side: 0 | 0.5 | 1, color = n.style.color) => {
    const width = measure(text);
    if (text) out.texts.push({ text, x: x - width * side, y, width, color });
  };
  placeLegend(n, box, out, measure);
  if (box.right - box.left < f || box.bottom - box.top < f) return out;
  if (isRound(n.kind)) {
    if (n.legend === "right") {
      // Both together lie in the middle.
      const spare = Math.max(0, box.right - box.left - (box.bottom - box.top)) / 2;
      for (const mark of [...out.bars, ...out.texts]) mark.x -= spare;
      box.left += spare;
      box.right -= spare;
    }
    placeSlices(n, box, out, measure, write);
    return out;
  }

  const sideways = n.kind === "bar";
  const isBars = n.kind === "column" || sideways;
  const stacked = n.stacked && n.kind !== "line";
  const count = n.categories.length;
  const value = (s: number, c: number) => n.series[s]?.values[c] ?? null;
  // Where each value begins and ends.
  const spans = n.series.map(() => n.categories.map((): { from: number; to: number } | null => null));
  for (let c = 0; c < count; c++) {
    let [up, down] = [0, 0];
    n.series.forEach((_, s) => {
      const v = value(s, c);
      const row = spans[s];
      if (!row || (v === null && !(stacked && !isBars))) return;
      const amount = v ?? 0;
      if (!stacked) row[c] = { from: 0, to: amount };
      // Bars grow in both directions. An area is one surface, so its values are simply added up.
      else if (amount >= 0 || !isBars) row[c] = { from: up, to: (up += amount) };
      else row[c] = { from: down, to: (down += amount) };
    });
  }
  const ends = spans.flatMap((row) => row.flatMap((p) => (p ? [p.from, p.to] : [])));
  // Bars and areas show amounts by their size, so they start at zero. Lines may start anywhere.
  const values = n.kind === "line" ? spans.flatMap((row) => row.flatMap((p) => (p ? [p.to] : []))) : [0, ...ends];
  const [low, high] = values.length > 0 ? [Math.min(...values), Math.max(...values)] : [0, 1];
  const near = n.kind === "line" && low > 0 && low < (high - low) * 2 ? 0 : low;
  const labelRoom = n.labels && !stacked;

  const names = n.categories;
  const nameWidth = sideways ? Math.min((box.right - box.left) * 0.4, Math.max(0, ...names.map(measure))) : 0;
  const length = sideways ? box.right - box.left - nameWidth : box.bottom - box.top - line;
  const widest = Math.max(measure(formatNumber(low)), measure(formatNumber(high)));
  const scale = scaleOf(near, high, Math.min(8, Math.max(2, Math.floor(length / (sideways ? Math.max(widest + f, f * 4) : line * 2)))), n.min, n.max);
  const tickText = scale.ticks.map((v) => formatNumber(v, scale.decimals));
  const tickWidth = n.axis ? Math.max(0, ...tickText.map(measure)) : 0;

  const plot = { ...box };
  if (sideways) {
    plot.left += nameWidth > 0 ? nameWidth + gap : 0;
    plot.right -= Math.max(tickWidth / 2, labelRoom ? widest + gap : 0);
    if (labelRoom && scale.min < 0) plot.left += widest + gap;
    if (n.axis) plot.bottom -= line;
  } else {
    if (n.axis) plot.left += tickWidth + gap;
    plot.top += labelRoom ? line : n.axis ? line / 2 : 0;
    plot.bottom -= line * (labelRoom && scale.min < 0 ? 2 : 1) + gap * 0.4;
  }
  if (plot.right - plot.left < 1 || plot.bottom - plot.top < 1) return out;

  const clamped = (v: number) => Math.min(1, Math.max(0, (v - scale.min) / (scale.max - scale.min)));
  const at = (v: number) => (sideways ? plot.left + clamped(v) * (plot.right - plot.left) : plot.bottom - clamped(v) * (plot.bottom - plot.top));
  const rule = (v: number, strong: boolean) =>
    out.rules.push(sideways ? { x1: at(v), y1: plot.top, x2: at(v), y2: plot.bottom, strong } : { x1: plot.left, y1: at(v), x2: plot.right, y2: at(v), strong });
  const base = scale.min <= 0 && scale.max >= 0 ? 0 : scale.min;
  if (n.axis)
    scale.ticks.forEach((v, i) => {
      if (v !== base) rule(v, false);
      if (sideways) write(tickText[i] ?? "", at(v), plot.bottom + line * 0.6, 0.5);
      else write(tickText[i] ?? "", plot.left - gap, at(v), 1);
    });

  const band = (sideways ? plot.bottom - plot.top : plot.right - plot.left) / count;
  const middle = (c: number) => (sideways ? plot.top : plot.left) + band * (c + 0.5);
  // Every second name, or fewer, when they would run into each other.
  const nameSizes = names.map(measure);
  const every = sideways ? Math.max(1, Math.ceil(line / band)) : [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50].find((k) => nameSizes.every((w, i) => i % k > 0 || w + gap <= band * k)) ?? (band >= f * 3 ? 1 : Math.ceil((f * 4) / band));
  names.forEach((name, c) => {
    if (c % every > 0) return;
    if (sideways) write(shorten(name, nameWidth + 0.01, measure), box.left + nameWidth, middle(c), 1);
    else write(shorten(name, band * every - gap * 0.5, measure), middle(c), box.bottom - line / 2, 0.5);
  });

  const others = out.texts.length;
  const label = (v: number, x: number, y: number, side: 0 | 0.5 | 1, color?: string) => write(formatNumber(v), x, y, side, color);
  if (isBars) {
    const space = Math.max(2, f * 0.08);
    const lanes = stacked ? 1 : n.series.length;
    const thick = Math.max(1, Math.min(f * 5, (band * 0.7 - space * (lanes - 1)) / lanes));
    const total = thick * lanes + space * (lanes - 1);
    for (let c = 0; c < count; c++) {
      const outermost = (positive: boolean) => spans.findLastIndex((row) => { const p = row[c]; return p && (positive ? p.to > p.from : p.to < p.from); });
      spans.forEach((row, s) => {
        const p = row[c];
        const v = value(s, c);
        if (!p || v === null) return;
        const color = chartColor(n, s);
        const across = middle(c) - total / 2 + (stacked ? 0 : s * (thick + space));
        const a = at(p.from);
        let b = at(p.to);
        const free = !stacked || outermost(v >= 0) === s;
        const size = Math.abs(b - a);
        // Parts of a stack are kept apart by what lies behind them.
        if (!free && size > space * 2) b += b > a ? -space : space;
        const [start, extent] = [Math.min(a, b), Math.abs(b - a)];
        const end = free && extent > 0 ? (sideways ? (b > a ? "right" : "left") : b < a ? "top" : "bottom") : null;
        const radius = Math.min(f * 0.2, thick / 2, extent);
        out.bars.push(sideways ? { x: start, y: across, width: extent, height: thick, color, end, radius } : { x: across, y: start, width: thick, height: extent, color, end, radius });
        if (!n.labels) return;
        const centre = across + thick / 2;
        const words = formatNumber(v);
        if (stacked) {
          const fits = sideways ? measure(words) + gap <= extent && line * 0.8 <= thick : line * 0.9 <= extent && measure(words) <= thick;
          if (fits) label(v, sideways ? start + extent / 2 : centre, sideways ? centre : start + extent / 2, 0.5, inkFor(color));
        } else if (sideways) {
          if (thick >= f * 0.8 && v >= scale.min && v <= scale.max) label(v, v < 0 ? b - gap * 0.6 : b + gap * 0.6, centre, v < 0 ? 1 : 0);
        } else if (measure(words) <= Math.max(thick + space, lanes === 1 ? band : 0) && v >= scale.min && v <= scale.max) label(v, centre, v < 0 ? b + line / 2 : b - line / 2, 0.5);
      });
    }
  } else {
    const width = Math.max(2, f * 0.14);
    // The last one lies on top. In a stack, the areas do not cover each other.
    spans.forEach((row, s) => {
      const color = chartColor(n, s);
      const runs: number[][] = [[]];
      row.forEach((p, c) => (p ? runs.at(-1)?.push(c) : runs.push([])));
      for (const run of runs) {
        if (run.length === 0) continue;
        const points = run.map((c) => ({ x: middle(c), y: at(row[c]?.to ?? 0) }));
        if (n.kind === "area" && points.length > 1)
          out.areas.push({ points: [...points, ...run.map((c) => ({ x: middle(c), y: at(stacked ? (row[c]?.from ?? 0) : base) })).reverse()], color, opacity: stacked ? 0.75 : 0.2 });
        if (points.length > 1) out.lines.push({ points, color, width });
        // Without neighbours, there would be nothing to see.
        if (n.kind === "line" ? band >= f * 1.2 || points.length === 1 : points.length === 1) for (const p of points) out.dots.push({ ...p, radius: width * 1.4, color });
        if (n.labels && !stacked)
          run.forEach((c, i) => {
            const v = value(s, c);
            const p = points[i];
            if (v === null || !p || measure(formatNumber(v)) + gap > band || v < scale.min || v > scale.max) return;
            // Below the point when another line passes right above it, and nowhere between two of them.
            const near = (y: number) => spans.some((other, k) => { const q = other[c]; return k !== s && q && Math.abs(at(q.to) - y) < line * 0.75; });
            const [above, below] = [p.y - line * 0.6, p.y + line * 0.6];
            if (!near(above)) label(v, p.x, above, 0.5);
            else if (!near(below) && below + line / 2 < plot.bottom) label(v, p.x, below, 0.5);
          });
      }
    });
  }
  if (n.axis || isBars) rule(base, true);
  if (n.labels && !stacked && !isBars) separate(out, others, line);
  return out;
}

/** Two labels on top of each other could not be read. The first one stays. The texts up to `keep` are no labels. */
function separate(out: ChartLayout, keep: number, line: number): void {
  const kept: ChartLayout["texts"] = [];
  out.texts.forEach((a, i) => {
    const hit = i >= keep && kept.some((b) => Math.abs(a.y - b.y) < line * 0.75 && a.x < b.x + b.width && b.x < a.x + a.width);
    if (!hit) kept.push(a);
  });
  out.texts = kept;
}

function placeLegend(n: ChartNode, box: { left: number; top: number; right: number; bottom: number }, out: ChartLayout, measure: Measure): void {
  const names = coloredNames(n);
  if (n.legend === "none" || (names.length < 2 && !isRound(n.kind))) return;
  const f = n.style.fontSize;
  const line = f * LINE_HEIGHT;
  const swatch = f * 0.7;
  const lead = swatch + f * 0.4;
  const add = (name: string, i: number, x: number, y: number, room: number) => {
    out.bars.push({ x, y: y - swatch / 2, width: swatch, height: swatch, color: chartColor(n, i), end: null, radius: swatch * 0.25 });
    const text = shorten(name, room - lead + 0.01, measure);
    if (text) out.texts.push({ text, x: x + lead, y, width: measure(text), color: n.style.color });
  };
  if (n.legend === "right") {
    const width = Math.min(n.width * 0.4, lead + Math.max(0, ...names.map(measure)));
    const shown = names.slice(0, Math.max(1, Math.floor(n.height / line)));
    const top = (n.height - shown.length * line) / 2;
    shown.forEach((name, i) => add(name, i, box.right - width, top + (i + 0.5) * line, width));
    box.right -= width + f;
    return;
  }
  const rows: { items: { name: string; i: number; width: number }[]; width: number }[] = [];
  names.forEach((name, i) => {
    const width = Math.min(n.width, lead + measure(name));
    const row = rows.at(-1);
    if (row && row.width + f * 1.2 + width <= n.width) {
      row.items.push({ name, i, width });
      row.width += f * 1.2 + width;
    } else rows.push({ items: [{ name, i, width }], width });
  });
  const shown = rows.slice(0, Math.max(1, Math.floor((n.height * 0.4) / line)));
  const top = n.legend === "top" ? 0 : n.height - shown.length * line;
  shown.forEach((row, r) => {
    let x = (n.width - row.width) / 2;
    for (const { name, i, width } of row.items) {
      add(name, i, x, top + (r + 0.5) * line, width);
      x += width + f * 1.2;
    }
  });
  if (n.legend === "top") box.top += shown.length * line + f * 0.5;
  else box.bottom -= shown.length * line + f * 0.5;
}

function placeSlices(n: ChartNode, box: { left: number; top: number; right: number; bottom: number }, out: ChartLayout, measure: Measure, write: (text: string, x: number, y: number, side: 0.5, color: string) => void): void {
  // Parts of a whole cannot be negative.
  const values = n.categories.map((_, i) => Math.max(0, n.series[0]?.values[i] ?? 0));
  const total = values.reduce((a, b) => a + b, 0);
  const radius = Math.min(box.right - box.left, box.bottom - box.top) / 2;
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const inner = n.kind === "donut" ? radius * 0.58 : 0;
  if (total <= 0) {
    out.slices.push({ x, y, radius, inner, from: 0, to: Math.PI * 2, color: "#D9D5E6" });
    return;
  }
  let from = -Math.PI / 2;
  values.forEach((v, i) => {
    if (v <= 0) return;
    const to = from + (v / total) * Math.PI * 2;
    const color = chartColor(n, i);
    out.slices.push({ x, y, radius, inner, from, to, color });
    const text = `${formatNumber((v / total) * 100, total > 0 && v / total < 0.1 ? 1 : 0)}%`;
    const distance = inner > 0 ? (inner + radius) / 2 : radius * 0.68;
    const room = to - from >= Math.PI ? distance : 2 * distance * Math.sin((to - from) / 2);
    if (n.labels && Math.hypot(measure(text), n.style.fontSize) <= Math.min(room, inner > 0 ? (radius - inner) * 1.15 : Infinity)) {
      const angle = (from + to) / 2;
      const whole = to - from > Math.PI * 1.99 && inner === 0;
      write(text, whole ? x : x + Math.cos(angle) * distance, whole ? y : y + Math.sin(angle) * distance, 0.5, inkFor(color));
    }
    from = to;
  });
}

/** The texts as objects, in the coordinates of the chart. */
export const chartTexts = (n: ChartNode, { texts }: ChartLayout): TextNode[] => {
  const height = n.style.fontSize * LINE_HEIGHT;
  const style = chartTextStyle(n.style);
  return texts.map(({ text, x, y, width, color }) => ({
    id: n.id, name: "", type: "text", text, spans: [], levels: [], x, y: y - height / 2, width: width + n.style.fontSize, height, rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal", style: { ...style, color },
  }));
};
