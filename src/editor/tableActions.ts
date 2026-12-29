/** What the user can do with tables and their cells. */
import { inkOn } from "@/engine/layouts";
import { DEFAULT_TEXT_STYLE } from "@/engine/factory";
import { LIMITS, type TableCell, type TableNode } from "@/engine/model";
import * as table from "@/engine/table";
import type { MessageKey } from "@/i18n/messages";
import { addNodes, finishTextEditing, fitText, startCellEditing, updateNodes } from "./actions";
import { currentDocument, documentStore } from "./documentStore";
import { cellsIn, currentSlide, editorStore, notify, selectCells, selectedTable } from "./editorStore";
import { t } from "./settings";

const selectedRange = (node: TableNode) => cellsIn(node, editorStore.getState());
const everything = (node: TableNode): table.CellRange => ({ top: 0, left: 0, bottom: node.rows.length - 1, right: node.columns.length - 1 });

export function changeTable(change: (node: TableNode) => TableNode, label: MessageKey = "hStyle", mergeKey: string | null = null): void {
  finishTextEditing();
  const node = selectedTable();
  if (node && !node.locked) updateNodes([node.id], label, (n) => (n.type === "table" ? change(n) : n), mergeKey && `${mergeKey}:${node.id}`);
}

/** Changes the selected cells, or all of them. */
export const changeSelectedCells = (change: Partial<TableCell>, mergeKey: string | null = null) => {
  const { cells } = editorStore.getState();
  const place = cells ? [cells.from, cells.to].map((a) => `${a.row},${a.column}`).join() : "";
  changeTable((n) => table.changeCells(n, selectedRange(n), (c) => ({ ...c, ...change })), "hStyle", mergeKey && `${mergeKey}:${place}`);
};

/** A table that would grow beyond the slide keeps its width, and its columns become narrower. */
function withinSlide(before: TableNode, after: TableNode): TableNode {
  const width = currentDocument(documentStore.getState())?.slideSize.width ?? Infinity;
  return after.width > before.width && after.x + after.width > width ? { ...after, width: Math.max(before.width, width - after.x) } : after;
}

export type TableOperation = "rowAbove" | "rowBelow" | "columnLeft" | "columnRight" | "deleteRows" | "deleteColumns" | "merge" | "split" | "evenColumns";

export function canDo(node: TableNode, range: table.CellRange | null, operation: TableOperation): boolean {
  const r = range ?? everything(node);
  switch (operation) {
    case "rowAbove":
    case "rowBelow":
      return table.canInsert(node, "row");
    case "columnLeft":
    case "columnRight":
      return table.canInsert(node, "column");
    // Without selected cells, it would not be clear which ones.
    case "deleteRows":
      return range !== null && r.bottom - r.top + 1 < node.rows.length;
    case "deleteColumns":
      return range !== null && r.right - r.left + 1 < node.columns.length;
    case "merge":
      return range !== null && table.canMerge(node, r);
    case "split":
      return range !== null && table.canSplit(node, r);
    case "evenColumns":
      return node.columns.length > 1;
  }
}

/** Without selected cells, rows and columns are added at the end. */
export function editTable(operation: TableOperation): void {
  finishTextEditing();
  const node = selectedTable();
  if (!node) return;
  const range = selectedRange(node);
  if (!canDo(node, range, operation)) return;
  const r = range ?? everything(node);
  const run = (change: (n: TableNode) => TableNode, next?: table.CellAddress) => {
    changeTable(change, "hTable");
    if (next) selectCells(node.id, next);
  };
  switch (operation) {
    case "rowAbove":
      return run((n) => table.insertLines(n, "row", r.top, 1, r.top), { row: r.top, column: r.left });
    case "rowBelow":
      return run((n) => table.insertLines(n, "row", r.bottom + 1), { row: r.bottom + 1, column: r.left });
    case "columnLeft":
      return run((n) => withinSlide(n, table.insertLines(n, "column", r.left, 1, r.left)), { row: r.top, column: r.left });
    case "columnRight":
      return run((n) => withinSlide(n, table.insertLines(n, "column", r.right + 1)), { row: r.top, column: r.right + 1 });
    case "deleteRows":
      return run((n) => table.removeLines(n, "row", r.top, r.bottom), { row: Math.max(0, r.top - 1), column: r.left });
    case "deleteColumns":
      return run((n) => table.removeLines(n, "column", r.left, r.right), { row: r.top, column: Math.max(0, r.left - 1) });
    case "merge":
      return run((n) => table.mergeCells(n, r), { row: r.top, column: r.left });
    case "split":
      return run((n) => table.splitCells(n, r));
    case "evenColumns":
      return run(table.evenColumns);
  }
}

/** Empties the selected cells. False when there are none. */
export function clearCells(): boolean {
  const node = selectedTable();
  const range = node && selectedRange(node);
  if (!node || !range) return false;
  if (!node.locked) updateNodes([node.id], "delete", (n) => (n.type === "table" ? table.changeCells(n, range, (c) => (c.text === "" ? c : { ...c, text: "" })) : n));
  return true;
}

/** Moves the selection by a cell, or its far corner with `extend`. False when no cell is selected. */
export function stepCell(rows: number, columns: number, extend: boolean): boolean {
  const node = selectedTable();
  const { cells } = editorStore.getState();
  if (!node || !cells || !selectedRange(node)) return false;
  const from = extend ? cells.to : cells.from;
  // Leaves merged cells on the far side.
  const r = table.cellRange(node, from);
  const to = {
    row: Math.min(node.rows.length - 1, Math.max(0, rows > 0 ? r.bottom + 1 : r.top + rows)),
    column: Math.min(node.columns.length - 1, Math.max(0, columns > 0 ? r.right + 1 : r.left + columns)),
  };
  selectCells(node.id, extend ? cells.from : to, to);
  return true;
}

export function editSelectedCell(): boolean {
  const node = selectedTable();
  if (!node || node.locked) return false;
  startCellEditing(node.id, editorStore.getState().cells?.from ?? { row: 0, column: 0 });
  return true;
}

/** Tab and Shift+Tab while typing. After the last cell, a new row begins. */
export function editNextCell(step: 1 | -1): void {
  const { editing } = editorStore.getState();
  if (!editing?.cell) return;
  const { nodeId, cell } = editing;
  finishTextEditing();
  const find = () => currentSlide()?.nodes.find((n) => n.id === nodeId);
  const node = find();
  if (node?.type !== "table") return;
  const list = table.visibleCells(node);
  const next = list[list.findIndex((a) => a.row === cell.row && a.column === cell.column) + step];
  if (next) return startCellEditing(nodeId, next);
  if (step < 0) return startCellEditing(nodeId, cell);
  updateNodes([nodeId], "hTable", (n) => (n.type === "table" ? table.insertLines(n, "row", n.rows.length) : n));
  const grown = find();
  startCellEditing(nodeId, grown?.type === "table" && grown.rows.length > node.rows.length ? { row: node.rows.length, column: 0 } : cell);
}

const tooLarge = (texts: readonly (readonly string[])[]) => {
  const columns = texts[0]?.length ?? 0;
  return texts.length > LIMITS.tableRows || columns > LIMITS.tableColumns || texts.length * columns > LIMITS.tableCells;
};

export function insertTable(texts: readonly (readonly string[])[], at?: { x: number; y: number }, label: MessageKey = "hAdd"): void {
  const size = currentDocument(documentStore.getState())?.slideSize;
  const slide = currentSlide();
  if (!size || !slide) return;
  const unit = Math.min(size.width, size.height) / 1080;
  const columns = texts[0]?.length ?? 1;
  const width = size.width * Math.min(0.85, Math.max(0.3, columns * 0.18));
  // Many rows or columns need smaller letters to stay on the slide.
  const fontSize = Math.round(Math.max(14, Math.min(32, (700 / texts.length) * 0.42, 240 / columns)) * unit);
  const style = { ...DEFAULT_TEXT_STYLE, fontSize, lineHeight: 1.4, color: inkOn(slide.background) };
  const made = fitText(table.createTable(t("table"), { x: 0, y: 0, width }, texts, style));
  const center = at ?? { x: size.width / 2, y: size.height * 0.54 };
  const x = Math.max(0, Math.min(size.width - width, center.x - width / 2));
  addNodes([{ ...made, x, y: Math.max(0, center.y - made.height / 2) }], label);
  if (tooLarge(texts)) notify("table", "errTableSize");
}

/** Into the selected cells, or null when there are none. */
export function pasteCells(texts: readonly (readonly string[])[]): boolean {
  finishTextEditing();
  const node = selectedTable();
  const range = node && selectedRange(node);
  if (!node || !range || node.locked) return false;
  const at = { row: range.top, column: range.left };
  updateNodes([node.id], "paste", (n) => (n.type === "table" ? withinSlide(n, table.fillCells(n, at, texts)) : n));
  const next = selectedTable();
  const [bottom, right] = [at.row + texts.length, at.column + (texts[0]?.length ?? 0)];
  if (next && (bottom > next.rows.length || right > next.columns.length)) notify("table", "errTableSize");
  selectCells(node.id, at, { row: bottom - 1, column: right - 1 });
  return true;
}
