import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { changeChart, closeChartData } from "@/editor/chartActions";
import { readTable } from "@/editor/clipboard";
import { sealHistory } from "@/editor/documentStore";
import { addCategory, addSeries, chartColor, chartGrid, fillChart, isRound, parseNumber, recolorChart, removeCategory, removeSeries } from "@/engine/chart";
import { LIMITS, type ChartNode } from "@/engine/model";
import { useT } from "../hooks";
import { Button, IconButton } from "../primitives/Button";
import { cn } from "../primitives/cn";

export const CHART_DATA_HEIGHT = 248;

export function focusChartData(): void {
  const first = document.querySelector<HTMLInputElement>('[data-cell="1:1"]');
  first?.focus();
  first?.select();
}

/** The numbers of a chart. They are entered as in a spreadsheet, and pasted from one. */
export function ChartDataPanel({ chart }: { chart: ChartNode }) {
  const t = useT();
  const body = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ row: number; column: number; text: string } | null>(null);
  const grid = chartGrid(chart);
  const round = isRound(chart.kind);
  const cell = (row: number, column: number) => body.current?.querySelector<HTMLInputElement>(`[data-cell="${row}:${column}"]`);

  useEffect(focusChartData, [chart.id]);

  const write = (row: number, column: number, texts: string[][], mergeKey: string | null) => changeChart((n) => fillChart(n, row, column, texts), "hChartData", mergeKey);
  const move = (e: KeyboardEvent, row: number, column: number) => {
    const next = cell(row, column);
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.select();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, row: number, column: number) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowUp") move(e, row - 1, column);
    else if (e.key === "ArrowDown") move(e, row + 1, column);
    else if (e.key === "Escape") {
      e.stopPropagation();
      closeChartData();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) move(e, row - 1, column);
      else if (row < grid.length - 1) move(e, row + 1, column);
      else add("row", column);
    }
  };
  const add = (what: "row" | "column", column = 0) => {
    changeChart((n) => (what === "row" ? addCategory(n, t("chartCategoryName", { n: n.categories.length + 1 })) : addSeries(n, t("chartSeriesName", { n: n.series.length + 1 }))), "hChartData");
    const [r, c] = what === "row" ? [grid.length, column] : [0, grid[0]?.length ?? 0];
    requestAnimationFrame(() => {
      cell(r, c)?.focus();
      cell(r, c)?.select();
    });
  };
  const swatch = (index: number, name: string) => (
    <span className="relative size-4 shrink-0 overflow-hidden rounded-[5px]" style={{ background: chartColor(chart, index) }}>
      <input type="color" aria-label={t("chartColorOf", { name })} title={t("chartColorOf", { name })} value={chartColor(chart, index).toLowerCase()} onBlur={sealHistory}
        onChange={(e) => { const color = e.target.value.toUpperCase(); changeChart((n) => recolorChart(n, index, color), "hStyle", `chart-color-${index}`); }} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </span>
  );
  const remove = (label: string, onClick: () => void) => (
    <button type="button" tabIndex={-1} aria-label={label} title={label} onClick={onClick} className="grid size-5 shrink-0 place-items-center rounded-md text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-hover [&_svg]:size-3.5"><X aria-hidden /></button>
  );
  const full = (count: number, limit: number) => count >= limit;

  return (
    <section aria-label={t("chartData")} className="flex h-full flex-col overflow-hidden">
      <header className="flex h-10 shrink-0 items-center gap-1 pr-2 pl-3">
        <h2 className="mr-2 shrink-0 font-semibold whitespace-nowrap">{t("chartData")}</h2>
        <Button className="h-8 shrink-0 px-2" disabled={full(chart.categories.length, LIMITS.chartCategories)} onClick={() => add("row")}><Plus aria-hidden />{t("chartAddCategory")}</Button>
        <Button className="h-8 shrink-0 px-2" disabled={full(chart.series.length, LIMITS.chartSeries)} onClick={() => add("column")}><Plus aria-hidden />{t("chartAddSeries")}</Button>
        <p className="ml-2 min-w-0 truncate text-xs text-ink-soft" title={t("chartDataHint")}>{t("chartDataHint")}</p>
        <IconButton size="small" side="top" className="ml-auto" icon={X} label={t("close")} onClick={closeChartData} />
      </header>
      <div ref={body} className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        <table className="border-separate border-spacing-0">
          <tbody>
            {grid.map((line, row) => (
              <tr key={row}>
                {line.map((value, column) => {
                  const head = row === 0 || column === 0;
                  const label = head
                    ? row === 0 ? t("chartSeriesName", { n: column }) : t("chartCategoryName", { n: row })
                    : `${line[0] || t("chartCategoryName", { n: row })}, ${grid[0]?.[column] || t("chartSeriesName", { n: column })}`;
                  const typing = draft?.row === row && draft.column === column ? draft.text : null;
                  const invalid = !head && typing !== null && typing.trim() !== "" && parseNumber(typing) === null;
                  if (row === 0 && column === 0) return <td key={column} className="sticky top-0 left-0 z-20 border-r border-b border-line bg-canvas" />;
                  const color = round ? (column === 0 ? row - 1 : null) : row === 0 ? column - 1 : null;
                  return (
                    <td key={column} className={cn("group border-r border-b border-line p-0", head && "bg-field", row === 0 && "sticky top-0 z-10 bg-canvas", column === 0 && "sticky left-0 z-10 bg-canvas")}>
                      <div className={cn("flex h-8 items-center gap-1", "w-32", head && "px-2", invalid && "bg-pink-accent/20")}>
                        {color !== null && swatch(color, value)}
                        <input
                          data-cell={`${row}:${column}`}
                          aria-label={label}
                          aria-invalid={invalid}
                          title={invalid ? t("chartNotNumber") : undefined}
                          inputMode={head ? "text" : "decimal"}
                          maxLength={LIMITS.chartName}
                          className={cn("h-full w-full min-w-0 bg-transparent outline-none select-text focus:ring-2 focus:ring-selection focus:ring-inset", head ? "rounded-md px-1 font-medium" : "px-2 text-right tabular-nums")}
                          value={typing ?? value}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const text = e.target.value;
                            setDraft({ row, column, text });
                            write(row, column, [[text]], `chart-${row}-${column}`);
                          }}
                          onBlur={() => {
                            setDraft(null);
                            sealHistory();
                          }}
                          onKeyDown={(e) => onKeyDown(e, row, column)}
                          onPaste={(e) => {
                            const texts = readTable(e.clipboardData);
                            if (!texts) return;
                            e.preventDefault();
                            setDraft(null);
                            write(row, column, texts, null);
                          }}
                        />
                        {row === 0 && chart.series.length > 1 && remove(t("chartRemove", { name: value }), () => changeChart((n) => removeSeries(n, column - 1), "hChartData"))}
                        {column === 0 && chart.categories.length > 1 && remove(t("chartRemove", { name: value }), () => changeChart((n) => removeCategory(n, row - 1), "hChartData"))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
