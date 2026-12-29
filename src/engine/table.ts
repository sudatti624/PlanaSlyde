/**
 * Tables. A merged cell lives in its top left place and spans the others, whose own
 * content is empty. Row heights are stored as measured, so that everything except
 * `fitTable` works without measuring text.
 */
import { chartTextStyle, chartWords } from "./chart";
import { createId } from "./id";
import { toLocal, type Point, type Rect } from "./geometry";
import { LIMITS, type CellStyle, type SceneNode, type TableCell, type TableNode, type TextNode, type TextStyle } from "./model";
import { resizeAnchored } from "./transform";

export interface CellAddress { row: number; column: number }
/** Inclusive on all sides. */
export interface CellRange { top: number; left: number; bottom: number; right: number }
export type TableAxis = "row" | "column";

export const EMPTY_CELL: TableCell = { text: "", style: {}, fill: null, valign: null, rowSpan: 1, colSpan: 1 };
export const MIN_COLUMN = 16;

const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const heights = (t: TableNode) => t.rows.map((r) => r.height);

/** Leaves out what is not set, so that it cannot hide the style below. */
export const definedStyle = (style: Partial<Record<keyof CellStyle, unknown>>): Partial<TextStyle> =>
  Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined));

interface Region extends CellAddress { rowSpan: number; colSpan: number; cell: TableCell }

/** The cell that is shown at each place. Null when the spans leave the table or overlap. */
export function ownersOf(cells: readonly (readonly TableCell[])[]): CellAddress[][] | null {
  const owners: (CellAddress | undefined)[][] = cells.map((row) => row.map(() => undefined));
  for (const [row, line] of cells.entries())
    for (const [column, cell] of line.entries()) {
      if (owners[row]?.[column]) {
        if (cell.rowSpan > 1 || cell.colSpan > 1) return null;
        continue;
      }
      const owner = { row, column };
      for (let r = row; r < row + cell.rowSpan; r++)
        for (let c = column; c < column + cell.colSpan; c++) {
          const places = owners[r];
          if (!places || c >= places.length || places[c]) return null;
          places[c] = owner;
        }
    }
  return owners as CellAddress[][];
}

const known = new WeakMap<TableNode["cells"], CellAddress[][]>();
function owners(t: TableNode): CellAddress[][] {
  let found = known.get(t.cells);
  if (!found) known.set(t.cells, (found = ownersOf(t.cells) ?? t.cells.map((line, row) => line.map((_, column) => ({ row, column })))));
  return found;
}

export const ownerOf = (t: TableNode, { row, column }: CellAddress): CellAddress => owners(t)[row]?.[column] ?? { row, column };
export const cellOf = (t: TableNode, { row, column }: CellAddress): TableCell => t.cells[row]?.[column] ?? EMPTY_CELL;

function regions(t: TableNode): Region[] {
  return owners(t).flatMap((line, row) => line.flatMap((o, column) => {
    if (o.row !== row || o.column !== column) return [];
    const cell = cellOf(t, o);
    return [{ row, column, rowSpan: cell.rowSpan, colSpan: cell.colSpan, cell }];
  }));
}
/** Every cell that is shown, once. */
export const visibleCells = (t: TableNode): CellAddress[] => regions(t).map(({ row, column }) => ({ row, column }));

/** Limits a range to the table and extends it until no merged cell is cut. */
export function wholeCells(t: TableNode, a: CellAddress, b: CellAddress = a): CellRange {
  const row = (v: number) => Math.min(t.rows.length - 1, Math.max(0, v));
  const column = (v: number) => Math.min(t.columns.length - 1, Math.max(0, v));
  const range = {
    top: row(Math.min(a.row, b.row)), bottom: row(Math.max(a.row, b.row)),
    left: column(Math.min(a.column, b.column)), right: column(Math.max(a.column, b.column)),
  };
  for (let grown = true; grown; ) {
    grown = false;
    for (const g of regions(t)) {
      const [bottom, right] = [g.row + g.rowSpan - 1, g.column + g.colSpan - 1];
      if (g.row > range.bottom || bottom < range.top || g.column > range.right || right < range.left) continue;
      if (g.row >= range.top && bottom <= range.bottom && g.column >= range.left && right <= range.right) continue;
      range.top = Math.min(range.top, g.row);
      range.left = Math.min(range.left, g.column);
      range.bottom = Math.max(range.bottom, bottom);
      range.right = Math.max(range.right, right);
      grown = true;
    }
  }
  return range;
}
/** The places of the cell that is shown at an address. */
export function cellRange(t: TableNode, at: CellAddress): CellRange {
  const { row, column } = ownerOf(t, at);
  const { rowSpan, colSpan } = cellOf(t, { row, column });
  return { top: row, left: column, bottom: row + rowSpan - 1, right: column + colSpan - 1 };
}
const inRange = (r: CellRange, a: CellAddress) => a.row >= r.top && a.row <= r.bottom && a.column >= r.left && a.column <= r.right;

/** In the coordinates of the table. */
export function rangeRect(t: TableNode, r: CellRange): Rect {
  const rows = heights(t);
  return {
    x: total(t.columns.slice(0, r.left)), y: total(rows.slice(0, r.top)),
    width: total(t.columns.slice(r.left, r.right + 1)), height: total(rows.slice(r.top, r.bottom + 1)),
  };
}

const indexAt = (sizes: readonly number[], at: number): number => {
  let end = 0;
  const found = sizes.findIndex((s) => at < (end += s));
  return found < 0 ? sizes.length - 1 : found;
};
export function cellAt(t: TableNode, point: Point): CellAddress {
  const p = toLocal(point, t);
  return ownerOf(t, { row: indexAt(heights(t), p.y - t.y), column: indexAt(t.columns, p.x - t.x) });
}

/** The line between two rows or columns at a point. `index` is the one before it. */
export function dividerAt(t: TableNode, point: Point, reach: number): { axis: TableAxis; index: number } | null {
  const p = toLocal(point, t);
  const [x, y] = [p.x - t.x, p.y - t.y];
  if (x < 0 || y < 0 || x > t.width || y > t.height) return null;
  const find = (sizes: readonly number[], at: number) => {
    let end = 0;
    return sizes.slice(0, -1).findIndex((s) => Math.abs(at - (end += s)) <= reach);
  };
  const column = find(t.columns, x);
  if (column >= 0) return { axis: "column", index: column };
  const row = find(heights(t), y);
  return row >= 0 ? { axis: "row", index: row } : null;
}

// Appearance

const isHeader = (t: TableNode, { row, column }: CellAddress) => (t.header.row && row === 0) || (t.header.column && column === 0);

export function cellStyle(t: TableNode, at: CellAddress): TextStyle {
  return {
    ...t.style, background: null, outline: null,
    ...(isHeader(t, at) && { fontWeight: Math.max(700, t.style.fontWeight), color: t.header.color }),
    ...definedStyle(cellOf(t, at).style),
  };
}
export function cellFill(t: TableNode, at: CellAddress): string | null {
  const own = cellOf(t, at).fill;
  if (own) return own;
  if (isHeader(t, at)) return t.header.fill;
  return (t.stripe && (at.row - (t.header.row ? 1 : 0)) % 2 === 1 ? t.stripe : null) ?? t.fill;
}

/** The text of a cell as a text object, in the coordinates of the table and at the top of its cell. */
export function cellText(t: TableNode, at: CellAddress): TextNode {
  const box = rangeRect(t, cellRange(t, at));
  return {
    id: t.id, name: t.name, type: "text", spans: [], levels: [], rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal",
    x: box.x + t.padding, y: box.y + t.padding, width: Math.max(1, box.width - t.padding * 2), height: Math.max(0, box.height - t.padding * 2),
    text: cellOf(t, at).text, style: cellStyle(t, at),
  };
}

/** Everything that needs a font: texts, the cells of tables, and charts. */
export const textsOf = (nodes: Iterable<SceneNode>): Pick<TextNode, "text" | "style">[] =>
  [...nodes].flatMap((n) => (n.type === "text" ? [n, ...n.spans.map((s) => ({ text: n.text.slice(s.start, s.end), style: { ...n.style, ...s.style } }))] : n.type === "chart" ? [{ text: chartWords(n), style: chartTextStyle(n.style) }] : n.type === "table" ? visibleCells(n).filter((a) => cellOf(n, a).text !== "").map((a) => ({ text: cellOf(n, a).text, style: cellStyle(n, a) })) : []));

export interface Segment { x1: number; y1: number; x2: number; y2: number }
/** The lines between the cells and around them. None inside of merged cells. */
export function tableLines(t: TableNode): Segment[] {
  const own = owners(t);
  const out: Segment[] = [];
  const starts = (sizes: readonly number[]) => sizes.reduce<number[]>((all, s) => [...all, (all.at(-1) ?? 0) + s], [0]);
  const [xs, ys] = [starts(t.columns), starts(heights(t))];
  const collect = (lines: number, places: number, differs: (line: number, place: number) => boolean, add: (line: number, from: number, to: number) => void) => {
    for (let line = 0; line <= lines; line++) {
      let from = -1;
      for (let place = 0; place <= places; place++) {
        const drawn = place < places && differs(line, place);
        if (drawn && from < 0) from = place;
        if (!drawn && from >= 0) {
          add(line, from, place);
          from = -1;
        }
      }
    }
  };
  collect(t.rows.length, t.columns.length, (r, c) => own[r - 1]?.[c] !== own[r]?.[c], (r, a, b) => out.push({ x1: xs[a] ?? 0, x2: xs[b] ?? 0, y1: ys[r] ?? 0, y2: ys[r] ?? 0 }));
  collect(t.columns.length, t.rows.length, (c, r) => own[r]?.[c - 1] !== own[r]?.[c], (c, a, b) => out.push({ x1: xs[c] ?? 0, x2: xs[c] ?? 0, y1: ys[a] ?? 0, y2: ys[b] ?? 0 }));
  return out;
}

// Size

/** Takes the size from the rows and columns. The top left corner stays in place. */
const sized = (t: TableNode): TableNode => ({ ...t, ...resizeAnchored(t, total(t.columns), total(heights(t)), { x: -1, y: -1 }) });

/**
 * Makes the rows high enough for their texts. When the frame was resized, the columns and
 * rows follow it first. `heightOf` measures a text that is wrapped at its width.
 */
export function fitTable(t: TableNode, heightOf: (text: TextNode) => number): TableNode {
  const [width, height] = [total(t.columns), total(heights(t))];
  const wider = Math.abs(width - t.width) >= 0.01 && width > 0;
  const higher = Math.abs(height - t.height) >= 0.01 && height > 0;
  const columns = wider ? t.columns.map((w) => (w * t.width) / width) : t.columns;
  const minimums = t.rows.map((r) => (higher ? (r.height * t.height) / height : r.min));
  const next = [...minimums];
  const wrapped = { ...t, columns };
  const spanning: [Region, number][] = [];
  for (const g of regions(t)) {
    const needed = heightOf(cellText(wrapped, g)) + t.padding * 2;
    if (g.rowSpan > 1) spanning.push([g, needed]);
    else next[g.row] = Math.max(next[g.row] ?? 0, needed);
  }
  for (const [g, needed] of spanning) {
    const last = g.row + g.rowSpan - 1;
    const missing = needed - total(next.slice(g.row, last + 1));
    if (missing > 0) next[last] = (next[last] ?? 0) + missing;
  }
  if (!wider && !higher && next.every((h, i) => Math.abs(h - (t.rows[i]?.height ?? 0)) < 0.01)) return t;
  return sized({ ...t, columns, rows: next.map((h, i) => ({ min: minimums[i] ?? h, height: h })) });
}

/** Moves the line behind a row or column. Columns share their space, rows push the others down. */
export function moveDivider(t: TableNode, axis: TableAxis, index: number, by: number): TableNode {
  if (axis === "row") return sized({ ...t, rows: t.rows.map((r, i) => (i === index ? { min: Math.max(1, r.height + by), height: Math.max(1, r.height + by) } : r)) });
  const [a, b] = [t.columns[index], t.columns[index + 1]];
  if (a === undefined || b === undefined) return t;
  const shift = Math.min(Math.max(0, b - MIN_COLUMN), Math.max(-Math.max(0, a - MIN_COLUMN), by));
  return { ...t, columns: t.columns.map((w, i) => (i === index ? a + shift : i === index + 1 ? b - shift : w)) };
}

export const evenColumns = (t: TableNode): TableNode => ({ ...t, columns: t.columns.map(() => t.width / t.columns.length) });

// Structure

function rebuild(t: TableNode, kept: readonly Region[], rows: TableNode["rows"], columns: number[], blank: (at: CellAddress) => TableCell): TableNode {
  const cells = rows.map((_, row) => columns.map((_, column) => blank({ row, column })));
  for (const { row, column, rowSpan, colSpan, cell } of kept) {
    const line = cells[row];
    if (line) line[column] = { ...cell, rowSpan, colSpan };
  }
  return sized({ ...t, rows, columns, cells });
}

export const canInsert = (t: TableNode, axis: TableAxis, count = 1) => {
  const [rows, columns] = axis === "row" ? [t.rows.length + count, t.columns.length] : [t.rows.length, t.columns.length + count];
  return rows <= LIMITS.tableRows && columns <= LIMITS.tableColumns && rows * columns <= LIMITS.tableCells;
};

/** New rows and columns look like the ones they were added next to. `like` is that neighbour. */
export function insertLines(t: TableNode, axis: TableAxis, at: number, count = 1, like = Math.max(0, at - 1)): TableNode {
  if (!canInsert(t, axis, count)) return t;
  const [start, span] = axis === "row" ? (["row", "rowSpan"] as const) : (["column", "colSpan"] as const);
  const kept = regions(t).map((g) =>
    g[start] >= at ? { ...g, [start]: g[start] + count } : g[start] + g[span] > at ? { ...g, [span]: g[span] + count } : g);
  const blank = (a: CellAddress): TableCell => {
    if (a[start] < at || a[start] >= at + count) return EMPTY_CELL;
    const { style, fill, valign } = cellOf(t, ownerOf(t, { ...a, [start]: like }));
    return { ...EMPTY_CELL, style, fill, valign };
  };
  const added = <T>(list: readonly T[]) => list.toSpliced(at, 0, ...Array.from({ length: count }, () => list[like] as T));
  return rebuild(t, kept, axis === "row" ? added(t.rows) : t.rows, axis === "column" ? added(t.columns) : t.columns, blank);
}

/** From and to are inclusive. At least one row and column always remains. */
export function removeLines(t: TableNode, axis: TableAxis, from: number, to: number): TableNode {
  const length = axis === "row" ? t.rows.length : t.columns.length;
  const count = to - from + 1;
  if (count < 1 || count >= length) return t;
  const [start, span] = axis === "row" ? (["row", "rowSpan"] as const) : (["column", "colSpan"] as const);
  const kept = regions(t).flatMap((g) => {
    const end = g[start] + g[span];
    const lost = Math.max(0, Math.min(end, to + 1) - Math.max(g[start], from));
    if (lost === g[span]) return [];
    return [{ ...g, [start]: g[start] > to ? g[start] - count : Math.min(g[start], from), [span]: g[span] - lost }];
  });
  const rest = <T>(list: readonly T[]) => list.toSpliced(from, count);
  return rebuild(t, kept, axis === "row" ? rest(t.rows) : t.rows, axis === "column" ? rest(t.columns) : t.columns, () => EMPTY_CELL);
}

export const canMerge = (t: TableNode, r: CellRange) => regions(t).filter((g) => inRange(r, g)).length > 1;
export const canSplit = (t: TableNode, r: CellRange) => regions(t).some((g) => inRange(r, g) && (g.rowSpan > 1 || g.colSpan > 1));

/** The first cell keeps its style and takes in all texts. */
export function mergeCells(t: TableNode, r: CellRange): TableNode {
  if (!canMerge(t, r)) return t;
  const inside = regions(t).filter((g) => inRange(r, g));
  const text = inside.map((g) => g.cell.text).filter((s) => s.trim() !== "").join("\n").slice(0, LIMITS.cellText);
  const first = cellOf(t, { row: r.top, column: r.left });
  const merged: Region = { row: r.top, column: r.left, rowSpan: r.bottom - r.top + 1, colSpan: r.right - r.left + 1, cell: { ...first, text } };
  return rebuild(t, [...regions(t).filter((g) => !inRange(r, g)), merged], t.rows, t.columns, () => EMPTY_CELL);
}

export function splitCells(t: TableNode, r: CellRange): TableNode {
  if (!canSplit(t, r)) return t;
  const kept = regions(t).map((g) => (inRange(r, g) ? { ...g, rowSpan: 1, colSpan: 1 } : g));
  return rebuild(t, kept, t.rows, t.columns, (at) => {
    if (!inRange(r, at)) return EMPTY_CELL;
    const { style, fill, valign } = cellOf(t, ownerOf(t, at));
    return { ...EMPTY_CELL, style, fill, valign };
  });
}

// Content

/** Changes every shown cell of a range, or of the whole table. */
export function changeCells(t: TableNode, r: CellRange | null, change: (cell: TableCell, at: CellAddress) => TableCell): TableNode {
  let changed = false;
  const own = owners(t);
  const cells = t.cells.map((line, row) => line.map((cell, column) => {
    const at = { row, column };
    const o = own[row]?.[column];
    if (o?.row !== row || o.column !== column || (r && !inRange(r, at))) return cell;
    const next = change(cell, at);
    if (next !== cell) changed = true;
    return next;
  }));
  return changed ? { ...t, cells } : t;
}

/** Without a range, the style of the table changes and no cell keeps its own. */
export function styleCells(t: TableNode, r: CellRange | null, style: CellStyle & Partial<TextStyle>): TableNode {
  if (r) return changeCells(t, r, (cell) => ({ ...cell, style: { ...cell.style, ...style } }));
  const rest = changeCells(t, null, (cell) => {
    const own = Object.entries(cell.style);
    const left = own.filter(([key]) => !(key in style));
    return left.length === own.length ? cell : { ...cell, style: Object.fromEntries(left) };
  });
  return { ...rest, style: { ...t.style, ...definedStyle(style) }, ...(style.color !== undefined && { header: { ...t.header, color: style.color } }) };
}

/** Writes texts from a cell on. The table grows as far as the limits allow. */
export function fillCells(t: TableNode, at: CellAddress, texts: readonly (readonly string[])[]): TableNode {
  const width = Math.max(0, ...texts.map((line) => line.length));
  let next = t;
  const grow = (axis: TableAxis, needed: number) => {
    const length = () => (axis === "row" ? next.rows.length : next.columns.length);
    while (length() < needed && canInsert(next, axis)) next = insertLines(next, axis, length());
  };
  grow("column", at.column + width);
  grow("row", at.row + texts.length);
  return changeCells(next, null, (cell, a) => {
    const text = texts[a.row - at.row]?.[a.column - at.column];
    return text === undefined || a.row < at.row || a.column < at.column ? cell : { ...cell, text: text.slice(0, LIMITS.cellText) };
  });
}

export function createTable(name: string, rect: Omit<Rect, "height">, texts: readonly (readonly string[])[], style: TextStyle): TableNode {
  const columns = Math.max(1, Math.min(LIMITS.tableColumns, Math.max(0, ...texts.map((line) => line.length))));
  const rows = Math.max(1, Math.min(LIMITS.tableRows, Math.floor(LIMITS.tableCells / columns), texts.length));
  const padding = Math.round(style.fontSize * 0.5);
  const height = style.fontSize * style.lineHeight + padding * 2;
  return {
    id: createId(), name, ...rect, height: height * rows, rotation: 0, opacity: 1, visible: true, locked: false, groups: [], part: null, action: null, shadow: null, blur: null, blend: "normal",
    type: "table",
    columns: Array.from({ length: columns }, () => rect.width / columns),
    rows: Array.from({ length: rows }, () => ({ min: height, height })),
    cells: Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => ({ ...EMPTY_CELL, text: (texts[r]?.[c] ?? "").slice(0, LIMITS.cellText) }))),
    style, padding, valign: "middle", fill: null, stripe: null,
    border: { color: "#B9B2CC", opacity: 1, width: 2 },
    header: { row: true, column: false, fill: "#8068F5", color: "#FFFFFF" },
  };
}

// Text with tabs, as spreadsheets copy and paste it

/** Null when the text is not a table. `certain`: the source says that it is one. */
export function parseTabText(source: string, certain = false): string[][] | null {
  const text = source.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (!certain && !text.includes("\t")) return null;
  const rows: string[][] = [[]];
  let value = "";
  let quoted = false;
  let fresh = true;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quoted) {
      if (c !== '"') value += c;
      else if (text.charAt(i + 1) === '"') {
        value += c;
        i++;
      } else quoted = false;
      continue;
    }
    if (c === '"' && fresh) {
      quoted = true;
      fresh = false;
    } else if (c === "\t" || c === "\n") {
      rows.at(-1)?.push(value);
      value = "";
      fresh = true;
      if (c === "\n") rows.push([]);
    } else {
      value += c;
      fresh = false;
    }
  }
  rows.at(-1)?.push(value);
  const width = rows[0]?.length ?? 0;
  // Ordinary text that happens to contain a tab has lines of different lengths, or an open quote.
  if (quoted || rows.some((r) => r.length !== width) || rows.length * width < 2) return null;
  return rows;
}

const quote = (s: string) => (/[\t\n"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
export function toTabText(t: TableNode, r: CellRange = { top: 0, left: 0, bottom: t.rows.length - 1, right: t.columns.length - 1 }): string {
  return t.cells.slice(r.top, r.bottom + 1).map((line) => line.slice(r.left, r.right + 1).map((c) => quote(c.text)).join("\t")).join("\n");
}
