import {
  BetweenVerticalEnd, BetweenVerticalStart, BetweenHorizontalEnd, BetweenHorizontalStart, ChevronDown, Columns3, Grid2x2Plus, PaintBucket, Table, TableCellsMerge, TableCellsSplit, TableColumnsSplit, TableRowsSplit, type LucideIcon,
} from "lucide-react";
import { ContextMenu, DropdownMenu, Popover } from "radix-ui";
import { useState } from "react";
import { sealHistory } from "@/editor/documentStore";
import { cellsIn } from "@/editor/editorStore";
import { canDo, changeSelectedCells, changeTable, editTable, insertTable, type TableOperation } from "@/editor/tableActions";
import type { TableNode } from "@/engine/model";
import { cellOf } from "@/engine/table";
import type { MessageKey } from "@/i18n/messages";
import { useEditor, useT } from "../hooks";
import { Button } from "../primitives/Button";
import { menuContent, menuItem, menuSeparator } from "../primitives/menu";
import { MARKERS } from "../panels/Effects";

const OPERATIONS: [TableOperation, LucideIcon, MessageKey][][] = [
  [["rowAbove", BetweenHorizontalStart, "rowAbove"], ["rowBelow", BetweenHorizontalEnd, "rowBelow"], ["columnLeft", BetweenVerticalStart, "columnLeft"], ["columnRight", BetweenVerticalEnd, "columnRight"]],
  [["merge", TableCellsMerge, "mergeCells"], ["split", TableCellsSplit, "splitCells"], ["evenColumns", Columns3, "evenColumns"]],
  [["deleteRows", TableRowsSplit, "deleteRows"], ["deleteColumns", TableColumnsSplit, "deleteColumns"]],
];

export function useCells(table: TableNode | null) {
  const cells = useEditor((s) => s.cells);
  const selection = useEditor((s) => s.selection);
  return table && cellsIn(table, { cells, selection });
}

/** The same commands for the tool bar and the menu of the right mouse button. */
export function TableItems({ table, menu }: { table: TableNode; menu: "dropdown" | "context" }) {
  const t = useT();
  const range = useCells(table);
  const { Item, Separator } = menu === "dropdown" ? DropdownMenu : ContextMenu;
  return OPERATIONS.map((group, i) => (
    <div key={i} role="none">
      {i > 0 && <Separator className={menuSeparator} />}
      {group.map(([id, Icon, label]) => <Item key={id} className={menuItem} disabled={!canDo(table, range, id)} onSelect={() => editTable(id)}><Icon aria-hidden />{t(label)}</Item>)}
    </div>
  ));
}

export function TableMenu({ table }: { table: TableNode }) {
  const t = useT();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className="gap-1 px-2" aria-label={t("tableMenu")} title={t("tableMenu")}><Table aria-hidden /><ChevronDown className="!size-3.5 text-ink-soft max-[1140px]:hidden" aria-hidden /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className={menuContent} onCloseAutoFocus={(e) => e.preventDefault()}><TableItems table={table} menu="dropdown" /></DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Changes the selected cells, or the table when none are selected. */
export function CellFillButton({ table }: { table: TableNode }) {
  const t = useT();
  const range = useCells(table);
  const color = range ? cellOf(table, { row: range.top, column: range.left }).fill : table.fill;
  const label = t(range ? "cellFill" : "tableFill");
  const set = (fill: string | null) => (range ? changeSelectedCells({ fill }, "cell-fill") : changeTable((n) => ({ ...n, fill }), "hStyle", "table-fill"));
  return (
    <Popover.Root onOpenChange={sealHistory}>
      <Popover.Trigger asChild>
        <Button size="icon" className="flex-col gap-0.5" aria-label={label} title={label}>
          <PaintBucket aria-hidden className="!size-4" />
          <span aria-hidden className="h-1 w-5 rounded-full outline outline-line" style={{ background: color ?? "transparent" }} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} className={`${menuContent} p-3`} onCloseAutoFocus={(e) => e.preventDefault()}>
          <div className="grid grid-cols-6 gap-2">
            {MARKERS.map((c) => (
              <Popover.Close key={c} aria-label={c} aria-pressed={c === color} onClick={() => set(c)}
                className="size-8 rounded-full border border-line transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-selection aria-pressed:ring-offset-2" style={{ background: c }} />
            ))}
          </div>
          <Popover.Close onClick={() => set(null)} className="mt-3 h-9 w-full rounded-control bg-field transition-colors hover:bg-hover">{t("none")}</Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const ROWS = 8;
const COLUMNS = 8;

/** A field of squares. The one under the pointer decides about the size of the new table. */
export function InsertTable({ labelClass }: { labelClass: string }) {
  const t = useT();
  const [size, setSize] = useState({ rows: 3, columns: 3 });
  return (
    <Popover.Root onOpenChange={() => setSize({ rows: 3, columns: 3 })}>
      <Popover.Trigger asChild>
        <Button className="px-2.5" aria-label={t("addTable")} title={t("addTable")}><Grid2x2Plus aria-hidden /><span className={labelClass}>{t("table")}</span></Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className={`${menuContent} p-3`} onCloseAutoFocus={(e) => e.preventDefault()}>
          <div role="group" aria-label={t("addTable")} className="grid grid-cols-8 gap-1">
            {Array.from({ length: ROWS * COLUMNS }, (_, i) => {
              const [rows, columns] = [Math.floor(i / COLUMNS) + 1, (i % COLUMNS) + 1];
              const inside = rows <= size.rows && columns <= size.columns;
              return (
                <Popover.Close
                  key={i}
                  aria-label={t("tableSize", { rows, columns })}
                  onPointerEnter={() => setSize({ rows, columns })}
                  onFocus={() => setSize({ rows, columns })}
                  onClick={() => insertTable(Array.from({ length: rows }, () => Array.from({ length: columns }, () => "")))}
                  className={`size-6 rounded-[6px] border outline-none ${inside ? "border-selection bg-active" : "border-line bg-field"}`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-center tabular-nums text-ink-soft">{t("tableSize", size)}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
